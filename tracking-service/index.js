const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const amqp = require('amqplib');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3004;
const JWT_SECRET = process.env.JWT_SECRET || 'secret';

const pool = new Pool({
  host: process.env.DB_HOST, port: process.env.DB_PORT,
  user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME,
});

let channel;

async function connectRabbitMQ(retries = 15) {
  for (let i = 0; i < retries; i++) {
    try {
      const conn = await amqp.connect(process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672');
      channel = await conn.createChannel();
      await channel.assertExchange('habit.events', 'topic', { durable: true });
      await channel.assertQueue('tracking.logged', { durable: true });
      await channel.assertQueue('habit.missed', { durable: true });
      await channel.bindQueue('tracking.logged', 'habit.events', 'tracking.logged');
      await channel.bindQueue('habit.missed', 'habit.events', 'habit.missed');
      console.log('[tracking-service] RabbitMQ connected');
      return;
    } catch (e) {
      console.log(`[tracking-service] RabbitMQ retry ${i + 1}/15...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

function publish(routingKey, data) {
  if (!channel) return;
  const payload = JSON.stringify({ ...data, timestamp: new Date().toISOString(), source: 'tracking-service' });
  channel.publish('habit.events', routingKey, Buffer.from(payload), { persistent: true });
  console.log(`[tracking-service] Published: ${routingKey}`, data);
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

async function calculateStreak(habitId) {
  const result = await pool.query(
    `SELECT logged_date FROM habit_logs WHERE habit_id=$1 ORDER BY logged_date DESC`,
    [habitId]
  );
  if (!result.rows.length) return 0;

  const dates = result.rows.map(r => new Date(r.logged_date).toDateString());
  let streak = 0;
  let current = new Date();
  current.setHours(0, 0, 0, 0);

  for (let i = 0; i < 365; i++) {
    const d = new Date(current);
    d.setDate(d.getDate() - i);
    if (dates.includes(d.toDateString())) {
      streak++;
    } else if (i > 0) {
      break;
    }
  }
  return streak;
}

// POST /tracking/log - log a habit entry
app.post('/tracking/log', authMiddleware, async (req, res) => {
  try {
    const { habit_id, value, notes, mood, logged_date } = req.body;
    if (!habit_id) return res.status(400).json({ error: 'habit_id required' });

    const date = logged_date || new Date().toISOString().split('T')[0];

    // Upsert - update if already logged today
    const result = await pool.query(
      `INSERT INTO habit_logs(habit_id, user_id, logged_date, value, notes, mood)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT (habit_id, logged_date) DO UPDATE
       SET value=EXCLUDED.value, notes=EXCLUDED.notes, mood=EXCLUDED.mood, created_at=NOW()
       RETURNING *`,
      [habit_id, req.user.userId, date, value, notes, mood]
    );
    const log = result.rows[0];

    // Fetch habit details for event
    const habitResult = await pool.query('SELECT name, category, target_value FROM habits WHERE id=$1', [habit_id]);
    const habit = habitResult.rows[0];

    const streak = await calculateStreak(habit_id);

    publish('tracking.logged', {
      logId: log.id,
      habitId: habit_id,
      userId: req.user.userId,
      habitName: habit?.name,
      category: habit?.category,
      value,
      target: habit?.target_value,
      streak,
      loggedDate: date,
    });

    res.status(201).json({ log, streak });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// GET /tracking/logs/:habitId - get logs for a habit
app.get('/tracking/logs/:habitId', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM habit_logs WHERE habit_id=$1 AND user_id=$2 ORDER BY logged_date DESC LIMIT 30`,
      [req.params.habitId, req.user.userId]
    );
    const streak = await calculateStreak(req.params.habitId);
    res.json({ logs: result.rows, streak });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /tracking/today - get today's logs for all habits
app.get('/tracking/today', authMiddleware, async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const result = await pool.query(
      `SELECT hl.*, h.name as habit_name, h.category, h.target_value, h.icon
       FROM habit_logs hl
       JOIN habits h ON h.id = hl.habit_id
       WHERE hl.user_id=$1 AND hl.logged_date=$2`,
      [req.user.userId, today]
    );
    res.json({ logs: result.rows, date: today });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /tracking/streaks - get streaks for all user habits
app.get('/tracking/streaks', authMiddleware, async (req, res) => {
  try {
    const habits = await pool.query(
      'SELECT id, name, category FROM habits WHERE user_id=$1 AND is_active=true',
      [req.user.userId]
    );
    const streaks = await Promise.all(
      habits.rows.map(async h => ({ ...h, streak: await calculateStreak(h.id) }))
    );
    res.json({ streaks });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /tracking/history - last N days for all habits
app.get('/tracking/history', authMiddleware, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;
    const result = await pool.query(
      `SELECT hl.*, h.name as habit_name, h.category, h.icon
       FROM habit_logs hl
       JOIN habits h ON h.id = hl.habit_id
       WHERE hl.user_id=$1 AND hl.logged_date >= CURRENT_DATE - $2
       ORDER BY hl.logged_date DESC`,
      [req.user.userId, days]
    );
    res.json({ logs: result.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/health', (_, res) => res.json({ status: 'ok', service: 'tracking-service' }));

async function start() {
  await connectRabbitMQ();
  app.listen(PORT, () => console.log(`[tracking-service] Running on port ${PORT}`));
}
start();
