// Sources the map reads. "requested" marks the three WhatsApp channels the project started from.
export const SOURCES = [
  {
    id: 'mtv', name: 'MTV Lebanon', kind: 'telegram', handle: 'MTVLebanonNews', requested: true,
    home: 'https://t.me/s/MTVLebanonNews',
    via: 'MTV Lebanon news feed, read from its public Telegram channel',
  },
  {
    id: 'daleel', name: 'Daleel Beiruty', kind: 'daleel', requested: true,
    url: 'https://whatsapp.com/channel/0029VaypNDA545uxBwO3UA0K', home: 'https://daleelbeiruty.com',
    via: 'Daleel Beiruty WhatsApp channel, read from the live channel mirror on daleelbeiruty.com (time of day only; date inferred)',
  },
  {
    id: '961', name: '961 News', kind: 'import', requested: true,
    url: 'https://whatsapp.com/channel/0029Va252iS84OmE1Foa3e1q', home: 'https://whatsapp.com/channel/0029Va252iS84OmE1Foa3e1q',
    via: 'WhatsApp channel with no public web feed. Posts appear here when imported with scripts/import-whatsapp.mjs',
  },
  {
    id: 'nna', name: 'National News Agency', kind: 'telegram', handle: 'nna_leb',
    home: 'https://t.me/s/nna_leb', via: 'Lebanon\'s state news agency (NNA), public Telegram channel',
  },
  {
    id: 'lbci', name: 'LBCI', kind: 'telegram', handle: 'LBCI_NEWS',
    home: 'https://t.me/s/LBCI_NEWS', via: 'LBCI news, public Telegram channel',
  },
  {
    id: 'lebanondebate', name: 'Lebanon Debate', kind: 'telegram', handle: 'LebanonDebate',
    home: 'https://t.me/s/LebanonDebate', via: 'Lebanon Debate, public Telegram channel',
  },
];
export const SOURCE_MAP = Object.fromEntries(SOURCES.map((s) => [s.id, s]));
