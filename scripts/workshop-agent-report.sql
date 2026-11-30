-- Run this script in Database Actions as ADMIN after creating DISCORD_APEX.
-- If you choose another temporary agent name in Lab 5, replace the value below
-- with that exact name before running the script and creating the Discord agent.

CREATE OR REPLACE VIEW admin.workshop_agent_report_v AS
SELECT agent_id,
       name,
       capability,
       language,
       version_no,
       updated_at
FROM admin.agent_profiles
WHERE owner_user_id = 'WORKSHOP_DEMO'
   OR name = 'lab5-apex-demo'
WITH READ ONLY;

GRANT SELECT ON admin.workshop_agent_report_v TO discord_apex;
