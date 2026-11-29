-- Apply as database owner after creating the civicresolve_runtime login.
-- Only the API holds this credential. Firebase authorization is enforced by the API.
GRANT USAGE ON SCHEMA public TO civicresolve_runtime;
GRANT SELECT, INSERT, UPDATE ON civic_complaints, civic_meta, civic_role_checks TO civicresolve_runtime;
GRANT SELECT, INSERT ON civic_subscribers, civic_videos TO civicresolve_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON civic_upload_parts, civic_request_limits TO civicresolve_runtime;
DO $$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['civic_complaints','civic_meta','civic_role_checks','civic_subscribers','civic_videos','civic_upload_parts','civic_request_limits']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tbl AND policyname='civic_server_access') THEN
            EXECUTE format('CREATE POLICY civic_server_access ON public.%I TO civicresolve_runtime USING (true) WITH CHECK (true)', tbl);
        END IF;
    END LOOP;
END $$;
