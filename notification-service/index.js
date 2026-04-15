const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const amqp = require('amqplib');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3006;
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

      // Listen to tracking and reminder events
      const qTrack = await channel.assertQueue('notifications.tracking.logged', { durable: true });
      await channel.bindQueue(qTrack.queue, 'habit.events', 'tracking.logged');
      channel.consume(qTrack.queue, async (msg) => {
        if (msg) {
          const data = JSON.parse(msg.content.toString());
          await createNotification(data.userId, data.habitId, 'streak', 
            `🔥 Streak: ${data.habitName}`,
            `You're on a ${data.streak}-day streak for "${data.habitName}"! Keep it up!`
          );
          channel.ack(msg);
        }
      });

      // Listen for reminder.triggered
      const qRemind = await channel.assertQueue('reminder.triggered', { durable: true });
      await channel.bindQueue(qRemind.queue, 'habit.events', 'reminder.triggered');
      channel.consume(qRemind.queue, async (msg) => {
        if (msg) {
          const data = JSON.parse(msg.content.toString());
          await createNotification(data.userId, data.habitId, 'reminder',
            `⏰ Reminder: ${data.habitName}`,
            `Don't forget to log your "${data.habitName}" habit today!`
          );
          channel.ack(msg);
        }
      });

      console.log('[notification-service] RabbitMQ connected & listening');
      return;
    } catch (e) {
      console.log(`[notification-service] RabbitMQ retry ${i + 1}/15...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

function publish(routingKey, data) {
  if (!channel) return;
  const payload = JSON.stringify({ ...data, timestamp: new Date().toISOString(), source: 'notification-service' });
  channel.publish('habit.events', routingKey, Buffer.from(payload), { persistent: true });
  console.log(`[notification-service] Published: ${routingKey}`);
}

async function createNotification(userId, habitId, type, title, message) {
  try {
    await pool.query(
      'INSERT INTO notifications(user_id, habit_id, type, title, message) VALUES($1,$2,$3,$4,$5)',
      [userId, habitId || null, type, title, message]
    );
    console.log(`[notification-service] Created notification for user ${userId}: ${title}`);
  } catch (e) {
    console.error('[notification-service] Error creating notification:', e.message);
  }
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

// GET /notifications - list user notifications
app.get('/notifications', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT n.*, h.name as habit_name, h.icon
       FROM notifications n
       LEFT JOIN habits h ON h.id = n.habit_id
       WHERE n.user_id=$1
       ORDER BY n.created_at DESC LIMIT 20`,
      [req.user.userId]
    );
    const unread = result.rows.filter(n => !n.is_read).length;
    res.json({ notifications: result.rows, unread });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /notifications/:id/read
app.put('/notifications/:id/read', authMiddleware, async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read=true WHERE id=$1 AND user_id=$2',
      [req.params.id, req.user.userId]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /notifications/read-all
app.put('/notifications/read-all', authMiddleware, async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET is_read=true WHERE user_id=$1', [req.user.userId]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /notifications/trigger-reminders - manual reminder trigger
app.post('/notifications/trigger-reminders', authMiddleware, async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const unlogged = await pool.query(
      `SELECT h.id, h.name, h.category FROM habits h
       WHERE h.user_id=$1 AND h.is_active=true
       AND h.id NOT IN (
         SELECT habit_id FROM habit_logs WHERE user_id=$1 AND logged_date=$2
       )`,
      [req.user.userId, today]
    );
    for (const h of unlogged.rows) {
      publish('reminder.triggered', {
        userId: req.user.userId,
        habitId: h.id,
        habitName: h.name,
        category: h.category,
      });
    }
    res.json({ triggered: unlogged.rows.length, habits: unlogged.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/health', (_, res) => res.json({ status: 'ok', service: 'notification-service' }));

async function start() {
  await connectRabbitMQ();

  // Scheduled daily reminders at startup and every hour
  async function triggerDailyReminders() {
    try {
      const today = new Date().toISOString().split('T')[0];
      const users = await pool.query('SELECT id FROM users');
      for (const u of users.rows) {
        const unlogged = await pool.query(
          `SELECT h.id, h.name FROM habits h
           WHERE h.user_id=$1 AND h.is_active=true
           AND h.id NOT IN (SELECT habit_id FROM habit_logs WHERE user_id=$1 AND logged_date=$2)`,
          [u.id, today]
        );
        for (const h of unlogged.rows) {
          publish('reminder.triggered', { userId: u.id, habitId: h.id, habitName: h.name });
        }
      }
      console.log(`[notification-service] Daily reminders triggered for ${users.rows.length} users`);
    } catch (e) { console.error('[notification-service] Reminder error:', e.message); }
  }

  setInterval(triggerDailyReminders, 60 * 60 * 1000); // every hour

  app.listen(PORT, () => console.log(`[notification-service] Running on port ${PORT}`));
}
start();
