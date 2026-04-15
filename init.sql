-- Users table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL,
  avatar VARCHAR(10) DEFAULT '🧑',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Refresh tokens
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Habits table
CREATE TABLE IF NOT EXISTS habits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(50) NOT NULL,
  description TEXT,
  target_value NUMERIC,
  target_unit VARCHAR(50),
  frequency VARCHAR(20) DEFAULT 'daily',
  icon VARCHAR(10) DEFAULT '✅',
  color VARCHAR(20) DEFAULT '#000000',
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Habit logs / tracking
CREATE TABLE IF NOT EXISTS habit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  habit_id UUID REFERENCES habits(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  logged_date DATE NOT NULL DEFAULT CURRENT_DATE,
  value NUMERIC,
  notes TEXT,
  mood INTEGER CHECK (mood BETWEEN 1 AND 5),
  created_at TIMESTAMP DEFAULT NOW()
);

-- Unique log per habit per day
CREATE UNIQUE INDEX IF NOT EXISTS idx_habit_log_unique ON habit_logs(habit_id, logged_date);

-- Analytics insights
CREATE TABLE IF NOT EXISTS analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  insight_type VARCHAR(100) NOT NULL,
  insight_text TEXT NOT NULL,
  category VARCHAR(50),
  data JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  habit_id UUID REFERENCES habits(id) ON DELETE SET NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Seed default habits for demo (will be linked to first registered user via trigger)
CREATE OR REPLACE FUNCTION seed_default_habits(p_user_id UUID)
RETURNS void AS $$
BEGIN
  INSERT INTO habits (user_id, name, category, description, target_value, target_unit, icon, color) VALUES
    (p_user_id, 'Sleep 8 Hours',       'sleep',       'Track your nightly sleep duration',    8,  'hours',   '😴', '#6366f1'),
    (p_user_id, 'Morning Exercise',    'exercise',    'Complete daily workout routine',        1,  'session', '🏃', '#10b981'),
    (p_user_id, 'Drink Water',         'water',       'Stay hydrated throughout the day',     8,  'glasses', '💧', '#0ea5e9'),
    (p_user_id, 'Healthy Meals',       'food',        'Log meals and track nutrition',        3,  'meals',   '🍎', '#f59e0b'),
    (p_user_id, 'Meditation',          'mental',      'Daily mindfulness and meditation',     10, 'minutes', '🧠', '#8b5cf6'),
    (p_user_id, 'Read / Study',        'learning',    'Daily reading or study sessions',      30, 'minutes', '📚', '#ec4899'),
    (p_user_id, 'Deep Work Blocks',    'productivity','Focused Pomodoro work sessions',       4,  'sessions','⏱️', '#f97316')
  ON CONFLICT DO NOTHING;
END;
$$ LANGUAGE plpgsql;
