# 🌱 HabitFlow — Habit Tracker Microservices App (v3)

## 🚀 Quick Start

```bash
docker compose up --build -d
```

## 🌐 Access Points

| Service                  | URL                              | Credentials           |
|--------------------------|----------------------------------|-----------------------|
| **Frontend App**         | http://localhost:3000            | Register an account   |
| **Admin Console**        | http://localhost:8081/admin      | admin / admin         |
| **RabbitMQ Console**     | http://localhost:15672           | guest / guest         |
| Auth API                 | http://localhost:3001            |                       |
| Habit API                | http://localhost:3003            |                       |
| Tracking API             | http://localhost:3004            |                       |
| Analytics API            | http://localhost:3005            |                       |
| Notification API         | http://localhost:3006            |                       |

## 📋 Admin Console (port 8081)

The Habit Tracking Admin Console (like Lab10's Order Tracking Admin Console) shows:

- **Recent Logs** — every habit logged by every user, with Delete button
- **Users** — all registered users, habit counts, today's logs, Clear Logs action
- **By Category** — completion rates per category with progress bars
- **Live Events** — real-time RabbitMQ event stream (polls every 5s)

Stats bar auto-refreshes every 10s without page reload.

## 🔧 Changes in v3

1. **Analytics bug fixed** — UUID string comparison fixed so `/analytics/:userId` no longer returns 403
2. **Analytics auto-runs on GET** — no need to manually trigger; insights update instantly
3. **Real-time analytics polling** — AnalyticsPage polls every 15s and shows live update indicator
4. **Admin Console added** — full Lab10-style admin at http://localhost:8081

## 🐇 RabbitMQ Events

- `user.created` — on register
- `habit.created` / `habit.updated` — on habit CRUD
- `tracking.logged` — every time a habit is logged (triggers analytics)
- `reminder.triggered` — hourly reminder events
- `habit.missed` — for unlogged habits

## 🛠 Useful Commands

```bash
# View all logs
docker compose logs -f

# Watch only tracking events
docker compose logs -f tracking-service

# Check RabbitMQ queues
docker exec rabbitmq rabbitmqctl list_queues name messages consumers

# Connect to DB
docker exec -it postgres psql -U habituser -d habitdb

# Fresh start
docker compose down -v && docker compose up --build -d
```
