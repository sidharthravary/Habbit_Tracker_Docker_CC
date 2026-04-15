const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const amqp = require('amqplib');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'secret';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'refreshsecret';

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
});

let channel;

async function connectRabbitMQ(retries = 15) {
  for (let i = 0; i < retries; i++) {
    try {
      const conn = await amqp.connect(process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672');
      channel = await conn.createChannel();
      const exchanges = ['habit.events'];
      for (const ex of exchanges) {
        await channel.assertExchange(ex, 'topic', { durable: true });
      }
      // Declare queues for fanout visibility in RabbitMQ UI
      await channel.assertQueue('user.created', { durable: true });
      await channel.bindQueue('user.created', 'habit.events', 'user.created');
      console.log('[auth-service] RabbitMQ connected');
      return;
    } catch (e) {
      console.log(`[auth-service] RabbitMQ not ready, retry ${i + 1}/${retries}...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  throw new Error('Could not connect to RabbitMQ');
}

function publishEvent(routingKey, data) {
  if (!channel) return;
  const payload = JSON.stringify({ ...data, timestamp: new Date().toISOString(), source: 'auth-service' });
  channel.publish('habit.events', routingKey, Buffer.from(payload), { persistent: true });
  console.log(`[auth-service] Published: ${routingKey}`, data);
}

// POST /auth/register
app.post('/auth/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;
    if (!email || !password || !name)
      return res.status(400).json({ error: 'email, password, name required' });

    const exists = await pool.query('SELECT id FROM users WHERE email=$1', [email]);
    if (exists.rows.length > 0)
      return res.status(409).json({ error: 'Email already registered' });

    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      'INSERT INTO users(email, password_hash, name) VALUES($1,$2,$3) RETURNING id,email,name,created_at',
      [email, hash, name]
    );
    const user = result.rows[0];

    // Seed default habits
    await pool.query('SELECT seed_default_habits($1)', [user.id]);

    const accessToken = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '1h' });
    const refreshToken = jwt.sign({ userId: user.id }, JWT_REFRESH_SECRET, { expiresIn: '7d' });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO refresh_tokens(user_id, token, expires_at) VALUES($1,$2,$3)',
      [user.id, refreshToken, expiresAt]
    );

    publishEvent('user.created', { userId: user.id, email: user.email, name: user.name });

    res.status(201).json({ accessToken, refreshToken, user: { id: user.id, email: user.email, name: user.name } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Registration failed', details: e.message });
  }
});

// POST /auth/login
app.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: 'email and password required' });

    const result = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
    if (result.rows.length === 0)
      return res.status(401).json({ error: 'Invalid credentials' });

    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const accessToken = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '1h' });
    const refreshToken = jwt.sign({ userId: user.id }, JWT_REFRESH_SECRET, { expiresIn: '7d' });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO refresh_tokens(user_id, token, expires_at) VALUES($1,$2,$3)',
      [user.id, refreshToken, expiresAt]
    );

    res.json({ accessToken, refreshToken, user: { id: user.id, email: user.email, name: user.name } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /auth/refresh
app.post('/auth/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'refreshToken required' });

    const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    const stored = await pool.query(
      'SELECT * FROM refresh_tokens WHERE token=$1 AND user_id=$2 AND expires_at > NOW()',
      [refreshToken, decoded.userId]
    );
    if (stored.rows.length === 0) return res.status(401).json({ error: 'Invalid or expired refresh token' });

    const userResult = await pool.query('SELECT id,email,name FROM users WHERE id=$1', [decoded.userId]);
    const user = userResult.rows[0];
    const accessToken = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '1h' });

    res.json({ accessToken });
  } catch (e) {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
});

// GET /auth/me  (verify token)
app.get('/auth/me', async (req, res) => {
  try {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ error: 'No token' });
    const token = auth.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);
    const result = await pool.query('SELECT id,email,name,avatar FROM users WHERE id=$1', [decoded.userId]);
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
    res.json({ user: result.rows[0] });
  } catch (e) {
    res.status(401).json({ error: 'Invalid token' });
  }
});

app.get('/health', (_, res) => res.json({ status: 'ok', service: 'auth-service' }));

async function start() {
  await connectRabbitMQ();
  app.listen(PORT, () => console.log(`[auth-service] Running on port ${PORT}`));
}
start();
