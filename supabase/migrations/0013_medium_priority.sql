-- 0013: three priority levels for queue tickets: normal, medium and urgent.
-- The enum order (normal < medium < urgent) is what keeps "descending priority" sorting correct.
alter type queue_priority add value if not exists 'medium' before 'urgent';
