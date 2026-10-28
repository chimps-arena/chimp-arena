-- ==========================================================================
-- CHIMP Arena - migration 0032: property plots in the 3D world
-- Run in the Supabase SQL editor AFTER 0031. Safe to re-run.
--
-- Every property-market property gets a physical plot in the Colyseus
-- world: a centre point (plot_x, plot_z, in world metres) and a facing
-- (plot_rotation, radians). Stored, not computed, on purpose - a position
-- derived from code would silently move whenever world size or zone layout
-- changes (the world was already resized once, 2026-10-28), and an NFT
-- owner's building moving is not acceptable.
--
-- Plots are assigned once by scripts/seed-property-plots.mjs (only ever
-- filling NULLs) and can be hand-adjusted afterwards while a property is
-- unsold. Once a property is sold AND placed, the trigger below makes its
-- plot immutable at the database level, so that guarantee doesn't rely on
-- every future script or admin edit remembering it.
-- ==========================================================================

alter table public.properties
  add column if not exists plot_x        double precision,
  add column if not exists plot_z        double precision,
  add column if not exists plot_rotation double precision not null default 0;

create or replace function public.lock_sold_property_plot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- First placement of an already-sold property (plot_x was NULL) is
  -- allowed - the 5 properties sold before plots existed need one.
  if old.asset_address is not null
     and old.plot_x is not null
     and (new.plot_x is distinct from old.plot_x
          or new.plot_z is distinct from old.plot_z
          or new.plot_rotation is distinct from old.plot_rotation) then
    raise exception 'property % is sold - its plot cannot move', old.id;
  end if;
  return new;
end;
$$;

drop trigger if exists properties_lock_sold_plot on public.properties;
create trigger properties_lock_sold_plot
  before update on public.properties
  for each row execute function public.lock_sold_property_plot();
