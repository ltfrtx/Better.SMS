-- Run only in an isolated test database; synthetic JWT claims, transaction rollback.
BEGIN;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM count(*) FROM public.bettersms_subject_reference_v1;
    RAISE EXCEPTION 'anonymous select unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{}',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.bettersms_subject_reference_v1) <> 0 THEN
    RAISE EXCEPTION 'missing uid unexpectedly sees reference';
  END IF;
  BEGIN
    UPDATE public.bettersms_subject_reference_v1 SET revision=revision;
    RAISE EXCEPTION 'authenticated update unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.bettersms_subject_reference_v1;
    RAISE EXCEPTION 'authenticated delete unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.bettersms_subject_reference_v1(revision,teacher_map) VALUES (1,'{}'::jsonb);
    RAISE EXCEPTION 'authenticated insert unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"81111111-1111-4111-8111-111111111111"}',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.bettersms_subject_reference_v1) <> 1 THEN
    RAISE EXCEPTION 'first authenticated user cannot read reference';
  END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"82222222-2222-4222-8222-222222222222"}',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.bettersms_subject_reference_v1) <> 1 THEN
    RAISE EXCEPTION 'second authenticated user cannot read shared reference';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'fictional anonymous denial, missing UID, authenticated read and write denial PASS' AS result;
