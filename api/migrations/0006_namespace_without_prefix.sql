-- Namespaces in gateway URLs drop the "usr_" prefix:
--   api.ark3.io/k7m2q9x4ab3c/vinted-apis/search_items
alter table users drop constraint if exists users_public_id_check;
alter table groups drop constraint if exists groups_owner_namespace_id_fkey;
alter table groups
  add constraint groups_owner_namespace_id_fkey
  foreign key (owner_namespace_id) references users(public_id) on update cascade;
update users set public_id = substring(public_id from 5) where public_id like 'usr\_%';
alter table users add constraint users_public_id_check check (public_id ~ '^[a-z0-9]{10,32}$');
