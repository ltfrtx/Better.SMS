-- Owner-only deployment template. Replace the marker in memory with a base64
-- encoded JSON map derived from the owner's private original. Never publish
-- an instantiated migration or map as a site/extension/source artifact.
-- This creates an independent shared reference; it does not touch user state.
CREATE TABLE public.bettersms_subject_reference_v1 (
  revision smallint PRIMARY KEY CHECK (revision = 1),
  teacher_map jsonb NOT NULL CHECK (jsonb_typeof(teacher_map) = 'object')
);
ALTER TABLE public.bettersms_subject_reference_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bettersms_subject_reference_v1 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bettersms_subject_reference_v1 TO authenticated;
CREATE POLICY bettersms_subject_reference_read_authenticated_v1
  ON public.bettersms_subject_reference_v1
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);
INSERT INTO public.bettersms_subject_reference_v1 (revision, teacher_map)
VALUES (1, convert_from(decode('__PRIVATE_REFERENCE_BASE64__', 'base64'), 'UTF8')::jsonb);
