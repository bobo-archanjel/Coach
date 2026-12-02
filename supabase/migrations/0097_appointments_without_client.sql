-- FitPilot — Kalendár: udalosť trénera bez klienta (len pre seba).
--
-- ČO: stĺpec appointments.client_id môže byť NULL. Riadok s client_id = NULL je osobná
--     udalosť trénera (trainer_id) — vidí, mení a maže ju len on. Žiadny klient ju nevidí
--     (klientska SELECT politika appointments_select_own_client vyžaduje zhodu client_id,
--     takže riadky bez klienta nikdy nevráti — politiku nemeníme).
-- PREČO: tréner si chce do kalendára zapísať aj vlastné veci (porada, voľno, osobný
--     tréning) bez toho, aby ich viazal na klienta.
-- POLITIKA: appointments_all_own_trainer (naposledy 0036) sa prepíše tak, že
--     trainer_id = auth.uid() A (client_id is null ALEBO klient patrí tomuto trénerovi),
--     v USING aj WITH CHECK. Cudzie client_id sa naďalej odmietne.
-- Ostatné: cudzí kľúč na clients(id) s on delete cascade ostáva (NULL ho neporuší);
--     billing_write_guard (0073) a remove_client_from_portfolio (0064, maže podľa
--     client_id = p_client_id) s NULL fungujú — osobné udalosti sa pri odstránení klienta
--     nemažú.
--
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Idempotentné. Predpoklad: migrácie 0026 a 0036 (tabuľka appointments a jej politiky).

alter table public.appointments alter column client_id drop not null;

drop policy if exists "appointments_all_own_trainer" on public.appointments;
create policy "appointments_all_own_trainer" on public.appointments for all
  using (
    trainer_id = auth.uid()
    and (
      client_id is null
      or exists (select 1 from public.clients c where c.id = client_id and c.trainer_id = auth.uid())
    )
  )
  with check (
    trainer_id = auth.uid()
    and (
      client_id is null
      or exists (select 1 from public.clients c where c.id = client_id and c.trainer_id = auth.uid())
    )
  );
