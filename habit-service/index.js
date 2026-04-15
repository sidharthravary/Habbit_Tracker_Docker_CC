const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const amqp = require('amqplib');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3003;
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
      await channel.assertQueue('habit.created', { durable: true });
      await channel.assertQueue('habit.updated', { durable: true });
      await channel.bindQueue('habit.created', 'habit.events', 'habit.created');
      await channel.bindQueue('habit.updated', 'habit.events', 'habit.updated');
      console.log('[habit-service] RabbitMQ connected');
      return;
    } catch (e) {
      console.log(`[habit-service] RabbitMQ retry ${i + 1}/15...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

function publish(routingKey, data) {
  if (!channel) return;
  const payload = JSON.stringify({ ...data, timestamp: new Date().toISOString(), source: 'habit-service' });
  channel.publish('habit.events', routingKey, Buffer.from(payload), { persistent: true });
  console.log(`[habit-service] Published: ${routingKey}`, data);
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

// GET /habits - list all habits (optionally filter by category)
app.get('/habits', authMiddleware, async (req, res) => {
  try {
    const { category } = req.query;
    let query = 'SELECT * FROM habits WHERE user_id=$1 AND is_active=true';
    const params = [req.user.userId];
    if (category && category !== 'all') {
      query += ' AND category=$2';
      params.push(category);
    }
    query += ' ORDER BY created_at ASC';
    const result = await pool.query(query, params);
    res.json({ habits: result.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /habits/:id
app.get('/habits/:id', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM habits WHERE id=$1 AND user_id=$2',
      [req.params.id, req.user.userId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ habit: result.rows[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /habits - create
app.post('/habits', authMiddleware, async (req, res) => {
  try {
    const { name, category, description, target_value, target_unit, frequency, icon, color } = req.body;
    if (!name || !category) return res.status(400).json({ error: 'name and category required' });
    const result = await pool.query(
      `INSERT INTO habits(user_id,name,category,description,target_value,target_unit,frequency,icon,color)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.user.userId, name, category, description, target_value, target_unit, frequency || 'daily', icon || '✅', color || '#000000']
    );
    const habit = result.rows[0];
    publish('habit.created', { habitId: habit.id, userId: req.user.userId, name, category });
    res.status(201).json({ habit });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /habits/:id - update
app.put('/habits/:id', authMiddleware, async (req, res) => {
  try {
    const { name, description, target_value, target_unit, frequency, icon, color } = req.body;
    const result = await pool.query(
      `UPDATE habits SET
        name=COALESCE($1,name), description=COALESCE($2,description),
        target_value=COALESCE($3,target_value), target_unit=COALESCE($4,target_unit),
        frequency=COALESCE($5,frequency), icon=COALESCE($6,icon), color=COALESCE($7,color),
        updated_at=NOW()
       WHERE id=$8 AND user_id=$9 RETURNING *`,
      [name, description, target_value, target_unit, frequency, icon, color, req.params.id, req.user.userId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    const habit = result.rows[0];
    publish('habit.updated', { habitId: habit.id, userId: req.user.userId, changes: req.body });
    res.json({ habit });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /habits/:id - soft delete
app.delete('/habits/:id', authMiddleware, async (req, res) => {
  try {
    await pool.query(
      'UPDATE habits SET is_active=false, updated_at=NOW() WHERE id=$1 AND user_id=$2',
      [req.params.id, req.user.userId]
    );
    publish('habit.updated', { habitId: req.params.id, userId: req.user.userId, changes: { is_active: false } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/health', (_, res) => res.json({ status: 'ok', service: 'habit-service' }));

async function start() {
  await connectRabbitMQ();
  app.listen(PORT, () => console.log(`[habit-service] Running on port ${PORT}`));
}
start();
