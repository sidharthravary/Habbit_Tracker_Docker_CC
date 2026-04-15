const express = require('express');
const session = require('express-session');
const { Pool } = require('pg');
const amqp = require('amqplib');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8081;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({
  secret: 'habit-admin-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 60 * 60 * 1000 }
}));

const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'habituser',
  password: process.env.DB_PASS || 'habitpass',
  database: process.env.DB_NAME || 'habitdb',
});

// In-memory live RabbitMQ event log (last 50)
const liveEvents = [];

function addEvent(routingKey, data) {
  liveEvents.unshift({
    routingKey,
    data,
    timestamp: new Date().toISOString(),
  });
  if (liveEvents.length > 50) liveEvents.pop();
}

async function connectRabbitMQ(retries = 20) {
  for (let i = 0; i < retries; i++) {
    try {
      const conn = await amqp.connect(process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672');
      const channel = await conn.createChannel();
      await channel.assertExchange('habit.events', 'topic', { durable: true });

      // Listen to ALL events on the exchange
      const events = ['tracking.logged', 'habit.created', 'habit.updated', 'user.created', 'reminder.triggered', 'habit.missed'];
      for (const event of events) {
        const q = await channel.assertQueue(`admin.${event}`, { durable: true });
        await channel.bindQueue(q.queue, 'habit.events', event);
        channel.consume(q.queue, (msg) => {
          if (msg) {
            try {
              const data = JSON.parse(msg.content.toString());
              addEvent(event, data);
              console.log(`[habit-admin] Event: ${event}`, data.habitName || data.name || '');
            } catch {}
            channel.ack(msg);
          }
        });
      }

      console.log('[habit-admin] RabbitMQ connected — listening to all events');
      return;
    } catch (e) {
      console.log(`[habit-admin] RabbitMQ retry ${i + 1}/${retries}...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  console.error('[habit-admin] Could not connect to RabbitMQ');
}

// Auth middleware
function requireLogin(req, res, next) {
  if (req.session.loggedIn) return next();
  res.redirect('/admin/login');
}

// ── Routes ──────────────────────────────────────────────────────

// Login
app.get('/admin/login', (req, res) => {
  res.render('login', { error: null });
});

app.post('/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    req.session.loggedIn = true;
    res.redirect('/admin');
  } else {
    res.render('login', { error: 'Invalid credentials' });
  }
});

app.post('/admin/logout', requireLogin, (req, res) => {
  req.session.destroy();
  res.redirect('/admin/login');
});

// Main dashboard — Habit Tracking Admin Console (like Lab10's Order Tracking Admin Console)
app.get('/admin', requireLogin, async (req, res) => {
  try {
    // All users with their habit + log counts
    const usersResult = await pool.query(`
      SELECT
        u.id, u.name, u.email, u.created_at,
        COUNT(DISTINCT h.id) FILTER (WHERE h.is_active = true) AS habit_count,
        COUNT(DISTINCT hl.id) FILTER (WHERE hl.logged_date = CURRENT_DATE) AS logged_today,
        COUNT(DISTINCT hl.id) AS total_logs
      FROM users u
      LEFT JOIN habits h ON h.user_id = u.id
      LEFT JOIN habit_logs hl ON hl.user_id = u.id
      GROUP BY u.id, u.name, u.email, u.created_at
      ORDER BY u.created_at DESC
    `);

    // Recent habit logs with full detail
    const logsResult = await pool.query(`
      SELECT
        hl.id, hl.logged_date, hl.value, hl.notes, hl.created_at,
        h.name AS habit_name, h.category, h.target_value, h.target_unit, h.icon,
        u.name AS user_name, u.email
      FROM habit_logs hl
      JOIN habits h ON h.id = hl.habit_id
      JOIN users u ON u.id = hl.user_id
      ORDER BY hl.created_at DESC
      LIMIT 50
    `);

    // Summary stats
    const statsResult = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM habits WHERE is_active = true) AS total_habits,
        (SELECT COUNT(*) FROM habit_logs WHERE logged_date = CURRENT_DATE) AS logged_today,
        (SELECT COUNT(*) FROM habit_logs) AS total_logs,
        (SELECT COUNT(*) FROM notifications WHERE is_read = false) AS unread_notifs
    `);

    // Category breakdown
    const categoryResult = await pool.query(`
      SELECT
        h.category,
        COUNT(DISTINCT h.id) AS habit_count,
        COUNT(hl.id) AS log_count
      FROM habits h
      LEFT JOIN habit_logs hl ON hl.habit_id = h.id AND hl.logged_date = CURRENT_DATE
      WHERE h.is_active = true
      GROUP BY h.category
      ORDER BY log_count DESC
    `);

    res.render('admin', {
      users: usersResult.rows,
      logs: logsResult.rows,
      stats: statsResult.rows[0],
      categories: categoryResult.rows,
      liveEvents: liveEvents.slice(0, 20),
      now: new Date().toLocaleString(),
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('DB Error: ' + e.message);
  }
});

// User detail page
app.get('/admin/users/:id', requireLogin, async (req, res) => {
  try {
    const userResult = await pool.query('SELECT * FROM users WHERE id=$1', [req.params.id]);
    if (!userResult.rows.length) return res.status(404).send('User not found');

    const habitsResult = await pool.query(`
      SELECT h.*,
        COUNT(hl.id) AS total_logs,
        MAX(hl.logged_date) AS last_logged
      FROM habits h
      LEFT JOIN habit_logs hl ON hl.habit_id = h.id
      WHERE h.user_id=$1 AND h.is_active=true
      GROUP BY h.id ORDER BY h.category, h.name
    `, [req.params.id]);

    const logsResult = await pool.query(`
      SELECT hl.*, h.name AS habit_name, h.category, h.icon
      FROM habit_logs hl
      JOIN habits h ON h.id = hl.habit_id
      WHERE hl.user_id=$1
      ORDER BY hl.logged_date DESC, hl.created_at DESC
      LIMIT 30
    `, [req.params.id]);

    res.render('user_detail', {
      user: userResult.rows[0],
      habits: habitsResult.rows,
      logs: logsResult.rows,
    });
  } catch (e) {
    res.status(500).send('Error: ' + e.message);
  }
});

// Delete a single log entry
app.post('/admin/logs/:id/delete', requireLogin, async (req, res) => {
  await pool.query('DELETE FROM habit_logs WHERE id=$1', [req.params.id]);
  res.redirect('back');
});

// Delete all logs for a user
app.post('/admin/users/:id/delete-logs', requireLogin, async (req, res) => {
  await pool.query('DELETE FROM habit_logs WHERE user_id=$1', [req.params.id]);
  res.redirect('back');
});

// JSON API for live events (AJAX polling)
app.get('/admin/api/events', requireLogin, (req, res) => {
  res.json({ events: liveEvents.slice(0, 20), count: liveEvents.length });
});

// JSON API for live stats (AJAX polling)
app.get('/admin/api/stats', requireLogin, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM habit_logs WHERE logged_date = CURRENT_DATE) AS logged_today,
        (SELECT COUNT(*) FROM habit_logs) AS total_logs,
        (SELECT COUNT(*) FROM users) AS total_users
    `);
    res.json(r.rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Root redirect
app.get('/', (req, res) => res.redirect('/admin'));

app.listen(PORT, () => {
  console.log(`[habit-admin] Admin console running on http://localhost:${PORT}/admin`);
});

connectRabbitMQ();
