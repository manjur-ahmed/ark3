-- Routing ranks APIs by reliability first in every mode; customers now only
-- choose what breaks ties between equally reliable APIs: speed (default) or
-- cost. Groups on the older balanced/reliability modes move to speed. Fixed
-- order ('priority') is no longer offered but stays valid for existing groups.
update groups set policy = jsonb_set(policy, '{mode}', '"speed"') where policy->>'mode' in ('balanced', 'reliability');
update group_functions set policy_override = jsonb_set(policy_override, '{mode}', '"speed"')
 where policy_override ? 'mode' and policy_override->>'mode' in ('balanced', 'reliability');
