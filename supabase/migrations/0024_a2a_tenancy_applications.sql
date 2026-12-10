-- 0024_a2a_tenancy_applications.sql
--
-- Viewing requests and lettings offers that prospect agents send through the
-- A2A skills request_viewing / submit_offer (raia ADR-510).
--
-- MoveHome is a neutral emitter: it records the request, forwards it to the
-- listing agency's platform and caches the last stage it read back. It holds
-- no vendor credentials and no identity or referencing data, so there are no
-- KYC or referencing tables here; the agency runs those checks itself.
--
-- Service-role only, like tbl_enquiries' agent writes: RLS on, no policies.

CREATE TABLE public.tbl_a2a_tenancy_applications (
    application_id      UUID         PRIMARY KEY,
    kind                TEXT         NOT NULL CHECK (kind IN ('viewing', 'offer')),
    raia_id             TEXT         NOT NULL
                          CHECK (raia_id ~ '^prop-[a-z]{2}-[a-z0-9-]{2,32}-[0-9]{4,}(-sale|-stay)?$'),
    agent_id            TEXT         NOT NULL
                          REFERENCES public.tbl_raia_agent_registry(agent_id),
    applicant_name      TEXT         NOT NULL CHECK (length(applicant_name) BETWEEN 1 AND 200),
    applicant_email     TEXT         NOT NULL CHECK (length(applicant_email) <= 254),
    applicant_phone     TEXT         NULL CHECK (applicant_phone IS NULL OR length(applicant_phone) <= 40),
    message             TEXT         NULL CHECK (message IS NULL OR length(message) <= 2000),
    viewing             JSONB        NULL,
    offer               JSONB        NULL,
    source              JSONB        NOT NULL,
    stage               TEXT         NOT NULL DEFAULT 'received' CHECK (stage IN (
                          'received', 'under_review', 'offer_agreed_in_principle',
                          'verification_in_progress', 'verification_complete', 'closed')),
    stage_updated_at    TIMESTAMPTZ  NULL,
    forwarded_at        TIMESTAMPTZ  NULL,
    forwarded_response  JSONB        NULL,
    submitted_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CHECK ((kind = 'viewing' AND viewing IS NOT NULL AND offer IS NULL)
        OR (kind = 'offer' AND offer IS NOT NULL))
);

COMMENT ON TABLE public.tbl_a2a_tenancy_applications IS
    'A2A viewing requests and lettings offers (raia ADR-510). MoveHome forwards '
    'each to the agency platform and caches the stage it reads back. No vendor '
    'credentials or verification data are stored here.';

-- Anti-spam counters: same email + listing, and per email per hour.
CREATE INDEX idx_a2a_applications_email_submitted
    ON public.tbl_a2a_tenancy_applications (applicant_email, submitted_at DESC);

ALTER TABLE public.tbl_a2a_tenancy_applications ENABLE ROW LEVEL SECURITY;
