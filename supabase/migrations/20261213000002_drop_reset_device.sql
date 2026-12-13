-- The "Reset device" action was removed from the admin panel. Regenerating a candidate's
-- access code is how they move to another computer, so nothing else depends on this function.

drop function if exists public.reset_device(uuid, uuid);
