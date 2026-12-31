CREATE OR REPLACE FUNCTION public.solvexa_get_workspace_members(p_workspace_id uuid,p_requester_id text)
RETURNS TABLE(user_id text,email text,name text,role text,created_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,neon_auth
AS $$
 SELECT m.user_id::text,u.email::text,u.name::text,m.role::text,m.created_at
 FROM public.solvexa_workspace_members m
 LEFT JOIN neon_auth."user" u ON u.id::text=m.user_id
 WHERE m.workspace_id=p_workspace_id
 AND EXISTS (SELECT 1 FROM public.solvexa_workspace_members me WHERE me.workspace_id=p_workspace_id AND me.user_id=p_requester_id)
 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,m.created_at
$$;
CREATE OR REPLACE FUNCTION public.solvexa_find_workspace_user(p_workspace_id uuid,p_requester_id text,p_email text)
RETURNS TABLE(user_id text,email text,name text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,neon_auth
AS $$
 SELECT u.id::text,u.email::text,u.name::text FROM neon_auth."user" u
 WHERE lower(u.email)=lower(p_email)
 AND EXISTS (SELECT 1 FROM public.solvexa_workspace_members me WHERE me.workspace_id=p_workspace_id AND me.user_id=p_requester_id AND me.role IN ('owner','admin'))
 LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.solvexa_get_workspace_members(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.solvexa_find_workspace_user(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.solvexa_get_workspace_members(uuid,text) TO solvexa_app;
GRANT EXECUTE ON FUNCTION public.solvexa_find_workspace_user(uuid,text,text) TO solvexa_app;
