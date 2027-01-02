ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS source_key text;
CREATE UNIQUE INDEX IF NOT EXISTS notifications_source_key_uidx ON public.notifications(source_key) WHERE source_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.notify_task_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE due_text text; assignment_changed boolean:=false; followup_changed boolean:=false;
BEGIN
 IF NEW.assigned_to IS NULL OR NEW.archived_at IS NOT NULL OR NEW.status='completed' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN assignment_changed:=true;
 ELSE assignment_changed:=OLD.assigned_to IS DISTINCT FROM NEW.assigned_to; followup_changed:=OLD.next_follow_up_at IS DISTINCT FROM NEW.next_follow_up_at; END IF;
 due_text:=CASE WHEN NEW.next_follow_up_at IS NOT NULL THEN ' Next follow-up: '||to_char(NEW.next_follow_up_at AT TIME ZONE 'Africa/Kampala','DD Mon YYYY HH24:MI')||'.'
   WHEN NEW.due_date IS NOT NULL THEN ' Due: '||to_char(NEW.due_date,'DD Mon YYYY')||'.' ELSE '' END;
 IF assignment_changed THEN
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(NEW.assigned_to,'New Kalexi responsibility assigned',NEW.title||due_text,'/follow-up-centre','task-assigned:'||NEW.id::text||':'||NEW.assigned_to::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
 ELSIF followup_changed AND NEW.next_follow_up_at IS NOT NULL THEN
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(NEW.assigned_to,'Kalexi follow-up rescheduled',NEW.title||due_text,'/follow-up-centre','task-rescheduled:'||NEW.id::text||':'||extract(epoch from NEW.next_follow_up_at)::bigint::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS notify_task_assignment_after_write ON public.tasks;
CREATE TRIGGER notify_task_assignment_after_write AFTER INSERT OR UPDATE OF assigned_to,next_follow_up_at,due_date,status ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.notify_task_assignment();

CREATE OR REPLACE FUNCTION public.notify_due_followups()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE t record; n integer:=0; due_at timestamptz;
BEGIN
 FOR t IN SELECT id,title,assigned_to,next_follow_up_at FROM public.tasks
  WHERE archived_at IS NULL AND status<>'completed' AND assigned_to IS NOT NULL AND next_follow_up_at IS NOT NULL AND next_follow_up_at<=now()
 LOOP
  due_at:=t.next_follow_up_at;
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(t.assigned_to,'Kalexi follow-up is due',t.title||' requires your next action.','/follow-up-centre','task-due:'||t.id::text||':'||extract(epoch from due_at)::bigint::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
  IF FOUND THEN n:=n+1; END IF;
 END LOOP;
 RETURN n;
END; $$;
REVOKE ALL ON FUNCTION public.notify_due_followups() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.notify_due_followups() TO service_role;
DO $$ DECLARE j bigint; BEGIN
 SELECT jobid INTO j FROM cron.job WHERE jobname='kalexi-follow-up-reminders' LIMIT 1;
 IF j IS NOT NULL THEN PERFORM cron.unschedule(j); END IF;
 PERFORM cron.schedule('kalexi-follow-up-reminders','*/15 * * * *','SELECT public.notify_due_followups()');
END; $$;


CREATE OR REPLACE FUNCTION public.notify_task_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE due_text text; assignment_changed boolean:=false; followup_changed boolean:=false;
BEGIN
 IF NEW.assigned_to IS NULL OR NEW.archived_at IS NOT NULL OR NEW.status='completed' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN assignment_changed:=true;
 ELSE assignment_changed:=OLD.assigned_to IS DISTINCT FROM NEW.assigned_to; followup_changed:=OLD.next_follow_up_at IS DISTINCT FROM NEW.next_follow_up_at; END IF;
 due_text:=CASE WHEN NEW.next_follow_up_at IS NOT NULL THEN ' Next follow-up: '||to_char(NEW.next_follow_up_at AT TIME ZONE 'Africa/Kampala','DD Mon YYYY HH24:MI')||'.'
   WHEN NEW.due_date IS NOT NULL THEN ' Due: '||to_char(NEW.due_date,'DD Mon YYYY')||'.' ELSE '' END;
 IF assignment_changed THEN
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(NEW.assigned_to,'New Kalexi responsibility assigned',NEW.title||due_text,'/follow-up-centre','task-assigned:'||NEW.id::text||':'||NEW.assigned_to::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
 ELSIF followup_changed AND NEW.next_follow_up_at IS NOT NULL THEN
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(NEW.assigned_to,'Kalexi follow-up rescheduled',NEW.title||due_text,'/follow-up-centre','task-rescheduled:'||NEW.id::text||':'||extract(epoch from NEW.next_follow_up_at)::bigint::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
