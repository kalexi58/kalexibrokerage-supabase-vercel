create extension if not exists pg_net with schema extensions;
select cron.unschedule(jobid) from cron.job where jobname = 'kalexi-messenger-seven-day-retention';
select cron.schedule('kalexi-messenger-seven-day-retention','*/15 * * * *',$job$
 select net.http_post(url := 'https://dtgtwayfdnwtphwgcymb.supabase.co/functions/v1/kalexi-messenger-retention',
 headers := jsonb_build_object('Content-Type','application/json'), body := '{}'::jsonb);
$job$);