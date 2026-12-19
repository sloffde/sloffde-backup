-- 修正前端 RPC 参数名：recent_visits(max_rows)、transfer_admin(target_user_id)
DROP FUNCTION IF EXISTS public.recent_visits(integer);
CREATE FUNCTION public.recent_visits(max_rows integer DEFAULT 200)
RETURNS SETOF public.site_visits
LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT * FROM public.site_visits ORDER BY created_at DESC LIMIT greatest(1, least(coalesce(max_rows, 200), 500)) $$;

DROP FUNCTION IF EXISTS public.transfer_admin(text);
CREATE FUNCTION public.transfer_admin(target_user_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN RETURN false; END IF;
  IF target_user_id IS NULL OR target_user_id = auth.uid() THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.roles WHERE user_id = target_user_id) THEN RETURN false; END IF;
  UPDATE public.roles SET role = 'manager', updated_at = now() WHERE role = 'admin';
  UPDATE public.roles SET role = 'admin', updated_at = now() WHERE user_id = target_user_id;
  RETURN true;
END $$;

GRANT EXECUTE ON FUNCTION public.recent_visits(integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.transfer_admin(text) TO anon, authenticated, service_role;
