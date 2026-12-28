
create policy mt_invited_no_direct_read on mt_private.staff_invited for select to authenticated using(false);
