-- ============================================================
-- Kids pop-ups, phase 4, part 1: the kids waiver kind
--
-- The kids waiver is its own document, beside the adult 'popup_waiver'. A
-- new enum value cannot be used in the transaction that adds it, so it lands
-- on its own before part 2 uses it. (specs/kids-popups.md)
-- ============================================================

alter type form_kind add value if not exists 'kids_popup_waiver';
