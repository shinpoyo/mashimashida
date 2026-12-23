-- ランキング順位計算・期間集計・レート制限掃除・作品カウンターの高速化インデックス
CREATE INDEX IF NOT EXISTS idx_scores_mode_score_player ON scores(mode, score DESC, player_hash);
CREATE INDEX IF NOT EXISTS idx_scores_mode_day_score ON scores(mode, day, score DESC, player_hash);
CREATE INDEX IF NOT EXISTS idx_scores_mode_week_score ON scores(mode, week, score DESC, player_hash);
CREATE INDEX IF NOT EXISTS idx_scores_mode_month_score ON scores(mode, month, score DESC, player_hash);
CREATE INDEX IF NOT EXISTS idx_scores_player_mode ON scores(player_hash, mode, score DESC);
CREATE INDEX IF NOT EXISTS idx_rate_reset ON rate(reset_at);
CREATE INDEX IF NOT EXISTS idx_plays_day_game ON plays(day, game);
