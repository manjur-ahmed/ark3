-- Adapter versions now keep their own test example (provenance.fixture), used
-- when publishing. Before this, publishing read the endpoint's single draft
-- slot, which a later build could reuse for a different function. Backfill
-- from that slot only where it still holds this exact adapter's mapping.
update adapter_versions av
   set provenance = av.provenance || jsonb_build_object('fixture', e.draft_mapping -> 'fixture')
  from endpoints e
 where e.id = av.endpoint_id
   and not av.provenance ? 'fixture'
   and e.draft_mapping ->> 'operation' = av.operation
   and e.draft_mapping -> 'mapping' = av.mapping
   and e.draft_mapping ? 'fixture';
