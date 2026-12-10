-- Replace legacy pending/watch limit orders left over from retired engines
update limit_orders
set
  status = 'cancelled',
  cancel_reason = 'engine replaced',
  closed_at = coalesce(closed_at, now()),
  updated_at = now()
where status in ('pending', 'watch')
  and indicator not in (
    'APEX_1R',
    'APEX_1R5',
    'APEX_2R',
    'halcyon-aegis',
    'halcyon-orion',
    'halcyon-vesper',
    'ketex',
    'SHETEX',
    'T 1.2',
    'T1'
  );
