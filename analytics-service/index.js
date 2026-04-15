const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const amqp = require('amqplib');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3005;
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
      const q = await channel.assertQueue('analytics.tracking.logged', { durable: true });
      await channel.bindQueue(q.queue, 'habit.events', 'tracking.logged');
      channel.consume(q.queue, async (msg) => {
        if (msg) {
          try {
            const data = JSON.parse(msg.content.toString());
            console.log('[analytics-service] Received tracking.logged:', data.habitName, 'streak:', data.streak);
            await runPatternAnalysis(data.userId).catch(e => console.error('Analysis error:', e));
          } catch (e) { console.error(e); }
          channel.ack(msg);
        }
      });
      console.log('[analytics-service] RabbitMQ connected & listening');
      return;
    } catch (e) {
      console.log(`[analytics-service] RabbitMQ retry ${i + 1}/15...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

async function runPatternAnalysis(userId) {
  if (!userId) return;
  const logs = await pool.query(
    `SELECT hl.logged_date, hl.value, h.category, h.name, h.target_value,
            EXTRACT(DOW FROM hl.logged_date) as day_of_week
     FROM habit_logs hl
     JOIN habits h ON h.id = hl.habit_id
     WHERE hl.user_id=$1 AND hl.logged_date >= CURRENT_DATE - 30
     ORDER BY hl.logged_date`,
    [userId]
  );

  const insights = [];
  const byCategory = {};
  for (const row of logs.rows) {
    if (!byCategory[row.category]) byCategory[row.category] = { weekday: 0, weekend: 0, total: 0 };
    const isWeekend = parseInt(row.day_of_week) === 0 || parseInt(row.day_of_week) === 6;
    byCategory[row.category].total++;
    if (isWeekend) byCategory[row.category].weekend++;
    else byCategory[row.category].weekday++;
  }

  for (const [cat, counts] of Object.entries(byCategory)) {
    const weekdayRate = counts.weekday / Math.max(1, counts.total - counts.weekend);
    const weekendRate = counts.weekend / Math.max(1, counts.weekend);
    if (weekdayRate > weekendRate * 1.5 && counts.weekend > 0) {
      insights.push({ type: 'weekend_drop', text: `Your ${cat} habits drop on weekends — consider setting weekend-friendly goals!`, category: cat });
    }
  }

  const recentLogs = await pool.query(
    `SELECT h.id, h.name, h.category, COUNT(hl.id) as log_count
     FROM habits h
     LEFT JOIN habit_logs hl ON hl.habit_id = h.id AND hl.logged_date >= CURRENT_DATE - 7
     WHERE h.user_id=$1 AND h.is_active=true
     GROUP BY h.id, h.name, h.category`,
    [userId]
  );

  for (const row of recentLogs.rows) {
    const rate = parseInt(row.log_count) / 7;
    if (rate === 0) {
      insights.push({ type: 'missed_habit', text: `You haven't logged "${row.name}" in the past 7 days. Let's get back on track! 💪`, category: row.category });
    } else if (rate >= 6 / 7) {
      insights.push({ type: 'strong_habit', text: `Amazing streak with "${row.name}"! You've been consistent all week. 🔥`, category: row.category });
    }
  }

  // Always delete & re-insert so page always gets fresh data
  await pool.query('DELETE FROM analytics WHERE user_id=$1', [userId]);
  for (const insight of insights) {
    await pool.query(
      'INSERT INTO analytics(user_id, insight_type, insight_text, category) VALUES($1,$2,$3,$4)',
      [userId, insight.type, insight.text, insight.category]
    );
  }
  if (insights.length > 0)
    console.log(`[analytics-service] Stored ${insights.length} insights for user ${userId}`);
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

// FIX: compare as strings to avoid UUID vs string mismatch
app.get('/analytics/:userId', authMiddleware, async (req, res) => {
  try {
    const paramId = String(req.params.userId).trim();
    const tokenId = String(req.user.userId).trim();
    if (paramId !== tokenId)
      return res.status(403).json({ error: 'Forbidden', paramId, tokenId });

    // Auto-run analysis so data is always fresh
    await runPatternAnalysis(tokenId).catch(e => console.error('inline analysis error:', e));

    const completionResult = await pool.query(
      `SELECT h.category,
              COUNT(DISTINCT h.id) as total_habits,
              COUNT(DISTINCT CASE WHEN hl.logged_date = CURRENT_DATE THEN hl.habit_id END) as completed_today
       FROM habits h
       LEFT JOIN habit_logs hl ON hl.habit_id = h.id
       WHERE h.user_id=$1 AND h.is_active=true
       GROUP BY h.category`,
      [tokenId]
    );

    const weekResult = await pool.query(
      `SELECT EXTRACT(DOW FROM logged_date) as dow, COUNT(*) as count
       FROM habit_logs hl
       JOIN habits h ON h.id = hl.habit_id
       WHERE hl.user_id=$1 AND hl.logged_date >= CURRENT_DATE - 7
       GROUP BY dow ORDER BY dow`,
      [tokenId]
    );

    const insights = await pool.query(
      'SELECT * FROM analytics WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10',
      [tokenId]
    );

    const totalHabits = completionResult.rows.reduce((s, r) => s + parseInt(r.total_habits), 0);
    const completedToday = completionResult.rows.reduce((s, r) => s + parseInt(r.completed_today), 0);
    const healthScore = totalHabits > 0 ? Math.round((completedToday / totalHabits) * 100) : 0;

    res.json({
      insights: insights.rows,
      completionByCategory: completionResult.rows,
      weeklyActivity: weekResult.rows,
      healthScore,
      completedToday,
      totalHabits,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/analytics/refresh', authMiddleware, async (req, res) => {
  try {
    await runPatternAnalysis(String(req.user.userId));
    res.json({ success: true, message: 'Analysis complete' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/health', (_, res) => res.json({ status: 'ok', service: 'analytics-service' }));

async function start() {
  await connectRabbitMQ();
  setInterval(async () => {
    try {
      const users = await pool.query('SELECT id FROM users');
      for (const u of users.rows) await runPatternAnalysis(u.id);
    } catch (e) { console.error('[analytics] Scheduled analysis error:', e.message); }
  }, 30 * 60 * 1000);
  app.listen(PORT, () => console.log(`[analytics-service] Running on port ${PORT}`));
}
start();
