-- Notify responsible officers whenever client-linked work is assigned or reassigned.
-- The existing notification listener already polls unread notifications and plays the configured sound.

CREATE OR REPLACE FUNCTION public.notify_assignee_of_client_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
BEGIN
  IF NEW.client_id IS NULL OR NEW.assigned_to IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.assigned_to IS NOT DISTINCT FROM NEW.assigned_to THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, title, body, link)
  VALUES (
    NEW.assigned_to,
    'Client follow-up assigned',
    NEW.title || CASE WHEN NEW.due_date IS NOT NULL THEN ' · Due ' || NEW.due_date::text ELSE '' END
      || CASE WHEN NULLIF(trim(COALESCE(NEW.detail, '')), '') IS NOT NULL THEN E'\n' || left(NEW.detail, 400) ELSE '' END,
    '/clients/' || NEW.client_id::text
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tasks_notify_client_assignee ON public.tasks;
CREATE TRIGGER tasks_notify_client_assignee
AFTER INSERT OR UPDATE OF assigned_to ON public.tasks
FOR EACH ROW
EXECUTE FUNCTION public.notify_assignee_of_client_task();
