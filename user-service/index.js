const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const amqp = require('amqplib');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3002;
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
      // Subscribe to user.created
      const q = await channel.assertQueue('user-service.user.created', { durable: true });
      await channel.bindQueue(q.queue, 'habit.events', 'user.created');
      channel.consume(q.queue, (msg) => {
        if (msg) {
          const data = JSON.parse(msg.content.toString());
          console.log('[user-service] user.created event:', data);
          channel.ack(msg);
        }
      });
      console.log('[user-service] RabbitMQ connected');
      return;
    } catch (e) {
      console.log(`[user-service] RabbitMQ retry ${i + 1}/15...`);
      await new Promise(r => setTimeout(r, 3000));
    }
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

app.get('/users/profile', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query('SELECT id,email,name,avatar,created_at FROM users WHERE id=$1', [req.user.userId]);
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ user: result.rows[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/users/profile', authMiddleware, async (req, res) => {
  try {
    const { name, avatar } = req.body;
    const result = await pool.query(
      'UPDATE users SET name=COALESCE($1,name), avatar=COALESCE($2,avatar), updated_at=NOW() WHERE id=$3 RETURNING id,email,name,avatar',
      [name, avatar, req.user.userId]
    );
    res.json({ user: result.rows[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/health', (_, res) => res.json({ status: 'ok', service: 'user-service' }));

async function start() {
  await connectRabbitMQ();
  app.listen(PORT, () => console.log(`[user-service] Running on port ${PORT}`));
}
start();
