-- Undoing an Excel import removes the outside contacts that import created. Let whoever
-- created a contact delete it, as well as admins.
create policy contacts_creator_delete on public.contacts for delete to authenticated using (created_by = (select auth.uid()));
