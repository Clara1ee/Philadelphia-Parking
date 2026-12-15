'use strict';
/* Everything that differs between cities lives here; the engine, map and screens never name a city.
   To add a city: build data/<id>/ with build/<id>.py (the four files in build/README.md), then add an
   entry to CITIES with the fields documented on the Philadelphia entry. */

/* ---------- holiday helpers ---------- */
const isoDate = (y, month, day) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** Day of month of the nth weekday (0 = Sunday) in a month. */
function nthWeekday(y, month, weekday, nth) {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + 7 * (nth - 1);
}
/** Day of month of the last weekday (0 = Sunday) in a month. */
function lastWeekday(y, month, weekday) {
  const last = new Date(Date.UTC(y, month, 0)).getUTCDate(),
    firstDay = new Date(Date.UTC(y, month - 1, last)).getUTCDay();
  return last - ((firstDay - weekday + 7) % 7);
}
/** Western Easter Sunday as [month, day] (Meeus/Jones/Butcher algorithm; the one-letter names follow the published algorithm). */
function easter(y) {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4;
  const g = Math.floor((8 * b + 13) / 25),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 19 * l) / 433);
  const month = Math.floor((h + l - 7 * m + 90) / 25);
  return [month, (h + l - 7 * m + 33 * month + 19) % 32];
}
/** Turns year -> [[month, day, name]] into a cached year -> Map('YYYY-MM-DD' -> name). */
function holidaySet(list) {
  const cache = new Map();
  return y => {
    if (!cache.has(y)) cache.set(y, new Map(list(y).map(([month, day, name]) => [isoDate(y, month, day), name])));
    return cache.get(y);
  };
}

/* ---------- calendars ---------- */
/* Philadelphia: the nine holidays when the PPA doesn't enforce meters or residential time limits. */
const PPA_HOLIDAYS = holidaySet(y => {
  const [easterMonth, easterDay] = easter(y);
  return [
    [1, 1, 'New Year’s Day'],
    [1, nthWeekday(y, 1, 1, 3), 'Martin Luther King Day'],
    [easterMonth, easterDay, 'Easter Sunday'],
    [5, lastWeekday(y, 5, 1), 'Memorial Day'],
    [6, 19, 'Juneteenth'],
    [7, 4, 'Independence Day'],
    [9, nthWeekday(y, 9, 1, 1), 'Labor Day'],
    [11, nthWeekday(y, 11, 4, 4), 'Thanksgiving'],
    [12, 25, 'Christmas Day'],
  ];
});

/* NYC Alternate Side Parking suspensions, from the official DOT calendars (2026, 2027). */
const NYC_ASP = new Map(
  Object.entries({
    '2026-01-01': 'New Year’s Day',
    '2026-01-06': 'Three Kings’ Day',
    '2026-01-19': 'Martin Luther King Jr. Day',
    '2026-02-12': 'Lincoln’s Birthday',
    '2026-02-16': 'Washington’s Birthday',
    '2026-02-17': 'Lunar New Year',
    '2026-02-18': 'Ash Wednesday',
    '2026-03-03': 'Purim',
    '2026-03-20': 'Idul-Fitr',
    '2026-03-21': 'Idul-Fitr',
    '2026-04-02': 'Holy Thursday, Passover',
    '2026-04-03': 'Good Friday, Passover',
    '2026-04-08': 'Passover',
    '2026-04-09': 'Passover, Orthodox Holy Thursday',
    '2026-04-10': 'Orthodox Good Friday',
    '2026-05-14': 'Ascension',
    '2026-05-22': 'Shavuot',
    '2026-05-23': 'Shavuot',
    '2026-05-25': 'Memorial Day',
    '2026-05-27': 'Idul-Adha',
    '2026-05-28': 'Idul-Adha',
    '2026-06-19': 'Juneteenth',
    '2026-07-03': 'Independence Day (observed)',
    '2026-07-04': 'Independence Day',
    '2026-07-23': 'Tisha B’Av',
    '2026-08-15': 'Feast of the Assumption',
    '2026-09-07': 'Labor Day',
    '2026-09-12': 'Rosh Hashanah',
    '2026-09-13': 'Rosh Hashanah',
    '2026-09-21': 'Yom Kippur',
    '2026-09-26': 'Sukkot',
    '2026-09-27': 'Sukkot',
    '2026-10-03': 'Shemini Atzeret',
    '2026-10-04': 'Simchas Torah',
    '2026-10-12': 'Indigenous Peoples’ Day',
    '2026-11-01': 'All Saints’ Day',
    '2026-11-03': 'Election Day',
    '2026-11-08': 'Diwali',
    '2026-11-11': 'Veterans Day',
    '2026-11-26': 'Thanksgiving',
    '2026-12-08': 'Immaculate Conception',
    '2026-12-25': 'Christmas Day',
    '2027-01-01': 'New Year’s Day',
    '2027-01-06': 'Three Kings’ Day',
    '2027-01-18': 'Martin Luther King Jr. Day',
    '2027-02-05': 'Lunar New Year’s Eve',
    '2027-02-06': 'Lunar New Year',
    '2027-02-07': 'Losar',
    '2027-02-10': 'Ash Wednesday',
    '2027-02-12': 'Lincoln’s Birthday',
    '2027-02-15': 'Washington’s Birthday',
    '2027-03-09': 'Idul-Fitr',
    '2027-03-10': 'Idul-Fitr',
    '2027-03-23': 'Purim',
    '2027-03-25': 'Holy Thursday',
    '2027-03-26': 'Good Friday',
    '2027-03-28': 'Easter',
    '2027-04-22': 'Passover',
    '2027-04-23': 'Passover',
    '2027-04-28': 'Passover',
    '2027-04-29': 'Passover, Orthodox Holy Thursday',
    '2027-04-30': 'Orthodox Good Friday',
    '2027-05-06': 'Ascension',
    '2027-05-16': 'Idul-Adha',
    '2027-05-17': 'Idul-Adha',
    '2027-05-31': 'Memorial Day',
    '2027-06-11': 'Shavuot',
    '2027-06-12': 'Shavuot',
    '2027-06-18': 'Juneteenth',
    '2027-06-19': 'Juneteenth',
    '2027-07-04': 'Independence Day',
    '2027-07-05': 'Independence Day (observed)',
    '2027-08-12': 'Tisha B’Av',
    '2027-08-15': 'Feast of the Assumption',
    '2027-09-06': 'Labor Day',
    '2027-10-02': 'Rosh Hashanah',
    '2027-10-03': 'Rosh Hashanah',
    '2027-10-11': 'Columbus Day, Yom Kippur',
    '2027-10-16': 'Sukkot',
    '2027-10-17': 'Sukkot',
    '2027-10-23': 'Shemini Atzeret',
    '2027-10-24': 'Simchat Torah',
    '2027-10-28': 'Diwali',
    '2027-11-01': 'All Saints’ Day',
    '2027-11-02': 'Election Day',
    '2027-11-11': 'Veterans Day',
    '2027-11-25': 'Thanksgiving',
    '2027-12-08': 'Immaculate Conception',
    '2027-12-24': 'Christmas (observed)',
    '2027-12-25': 'Christmas Day',
    '2027-12-31': 'New Year’s Day (observed)',
  }),
);

/* Pittsburgh: the Parking Authority's published list of holidays with no meter enforcement
   (Meter Policies page, checked December 14, 2026). Later years aren't published yet. */
const PGH_DISTRICTS = {
  'south-side': 'South Side Parking Enhancement District',
  lawrenceville: 'Lawrenceville Mobility Enhancement District',
};
const PGH_METER_HOLIDAYS = new Map([
  ['2026-01-01', 'New Year’s Day'],
  ['2026-01-19', 'Martin Luther King Day'],
  ['2026-04-03', 'Good Friday'],
  ['2026-05-25', 'Memorial Day'],
  ['2026-06-19', 'Juneteenth'],
  ['2026-07-04', 'Independence Day'],
  ['2026-09-07', 'Labor Day'],
  ['2026-11-11', 'Veterans Day'],
  ['2026-11-26', 'Thanksgiving'],
  ['2026-11-27', 'the day after Thanksgiving'],
  ['2026-11-28', 'Small Business Saturday'],
  ['2026-12-25', 'Christmas'],
  ['2026-12-26', 'the day after Christmas'],
  ['2027-01-01', 'New Year’s Day'],
]);

/* NYC "major legal holidays": meters are not in effect (DOT / NYC311). */
const NYC_MLH = new Set([
  '2026-01-01',
  '2026-05-25',
  '2026-07-03',
  '2026-07-04',
  '2026-09-07',
  '2026-11-26',
  '2026-12-25',
  '2027-01-01',
  '2027-05-31',
  '2027-07-04',
  '2027-07-05',
  '2027-09-06',
  '2027-11-25',
  '2027-12-24',
  '2027-12-25',
  '2027-12-31',
]);

/* ---------- shared text ---------- */
const PA_LAW = {
  text: 'Within 15 ft of a hydrant, 20 ft of a crosswalk at a corner, or 30 ft before a stop sign or traffic signal; in front of a driveway; double parked; on a sidewalk or crosswalk.',
  src: 'Pennsylvania Vehicle Code §3353',
};
const BOOK = [
  ['SpotHero', 'https://spothero.com/'],
  ['ParkWhiz', 'https://www.parkwhiz.com/'],
];
const money2 = cents => `$${(cents / 100).toFixed(2)}`;

/* ---------- cities ---------- */
const CITIES = {
  phl: {
    // identity and map view
    id: 'phl',
    name: 'Philadelphia',
    short: 'Philly',
    center: [-75.165, 39.952],
    zoom: 13.2,
    bounds: [
      [-75.6, 39.75],
      [-74.7, 40.25],
    ],
    // start screen and search
    example: '1800 Spruce St',
    tries: [
      ['1800 Spruce St', 'Rittenhouse', '1800 Spruce St'],
      ['1000 Arch St', 'Chinatown', 'Exact curbs, 1000 Arch'],
    ],
    exact:
      'Between Broad and 6th Streets, Spring Garden to South, the city read every sign, so you get the exact curb. Elsewhere, including Rittenhouse, answers come from meter records, street cleaning, permit blocks, closures and the Spruce and Pine curb map. Anything else is marked unknown, never guessed.',
    sources:
      'Sources: City of Philadelphia open data (street centerlines, SweepPHL routes, snow routes, street-closure permits, 2015 meter inventory, Spruce and Pine curb zones), the city’s SMART project curb data (June 2025), PPA permit blocks, PPA 2025 meter rates and PPA garage pages. Downloaded December 14, 2026; rules rechecked December 14, 2026, including the PPA’s nine free holidays. Street cleaning is off until spring; use the time menu to preview a 2026 summer weekday.',
    stats: (data, segs) => [
      ['5,551', 'curbs read sign by sign'],
      [segs.filter(segment => segment.meters).length.toLocaleString(), 'metered blocks'],
      [segs.filter(segment => segment.clean).length.toLocaleString(), 'cleaning-route blocks'],
      [data.garages.filter(garage => garage[6] === 'g').length, 'PPA garages with rates'],
    ],
    presets: [['Summer weekday, 2026 season', () => fromLocal(2026, 7, 15, 10, 30)]],
    // payment, booking, the law, garages
    pay: {
      name: 'meterUP',
      url: 'https://www.meterup.org/',
      note: 'meterUP adds 40¢ to each payment or extension. Paying at the kiosk has no fee.',
    },
    book: BOOK,
    law: PA_LAW,
    garages: {
      g: 'PPA garage',
      l: 'PPA parking lot',
      link: 'PPA page',
      note: 'From the PPA’s website, checked December 14, 2026. Prices change, so confirm at the entrance. Private garages don’t publish their rates as open data, so they aren’t on this map.',
    },
    // rule calendars: snow routes, street cleaning, holidays and suspended rules
    snow: true,
    cleaning: {
      seasons: { 2026: ['2026-04-06', '2026-10-29'] },
      src: 'City SweepPHL broom routes',
      note: inSeason =>
        `Ran April 6 to October 29 in 2026, with tickets from April 20. ${inSeason ? 'In season.' : 'Off season now; 2027 dates aren’t announced yet.'}`,
    },
    /** Text of a holiday that frees paid and time-limited parking at clock, or null. */
    holiday(clock) {
      const name = PPA_HOLIDAYS(clock.y).get(clock.ymd);
      return name ? `Free: ${name}, the PPA doesn’t enforce meters or time limits` : null;
    },
    /** Is a sign rule with this flag ('asp', 'meter') switched off at clock? */
    suspended: () => false,
    // meters: { text: label, perHour: dollars per hour, src: source line } for a meter band
    rate(ctx, band) {
      if (ctx.inCore || ctx.inArea) {
        const rate = band[3] >= 240 ? 2.5 : ctx.inCore ? 4 : 3.5;
        return { text: `$${rate.toFixed(2)}/hr`, perHour: rate, src: 'PPA Center City rates, July 2025' };
      }
      return {
        text: `${money2(band[4])}/hr in the 2015 record`,
        perHour: band[4] / 100,
        src: 'City meter inventory (2015). The current rate isn’t published.',
      };
    },
    // "where this comes from" lines on the curb card: [trust level, trust label].
    // meterLine may also have forCurb(c) -> { heading, src, tag } when it depends on the curb (Pittsburgh).
    meterLine: {
      src: 'City meter inventory (2015) for hours and limits.',
      tag: ['md', 'Medium: hours are from 2015, check the kiosk'],
      none: {
        text: 'The city’s meter list has none on this side of the block.',
        src: 'City meter inventory (2015)',
        tag: ['lo', 'Low: the list is from 2015'],
      },
    },
    signLine: { src: 'City SMART project curb inventory, signs as of June 2025', tag: ['hi', 'High: read from street imagery'] },
    curbMap: { src: 'Streets Dept. Spruce and Pine curb zones, updated Oct 2024', tag: ['md', 'Medium: no hours in the data'] },
    closurePermitUrl: id =>
      `https://stsweb.phila.gov/StreetClosureAPI/api/Permits/GetPermitPDF.pdf/?permitId=${encodeURIComponent(id)}`,
    permitLine: (segment, curb) => ({
      text: curb.perm
        ? `District ${segment.permit[0]}. Cars without that permit get only the time on the sign. Since January 2026 guest day passes are bought online with the guest’s plate ($7 a day).`
        : `District ${segment.permit[0]} covers the other side of this block.`,
      src: 'PPA permit blocks, city open data',
      tag: ['md', 'Medium: hours and limit aren’t in the data'],
    }),
    permitVerdict: segment =>
      `District ${segment.permit[0]} permit holders can stay. Everyone else gets only the time on the sign; its hours aren’t in city data.`,
    unknown(curb) {
      const unknown = [];
      if (!curb.zone) {
        unknown.push('loading zones', 'rush-hour bans', 'valet and tow zones');
        if (!curb.meters) unknown.push('meters');
      }
      unknown.push('temporary signs for moves or events');
      return unknown;
    },
    zoneNote: curb => (curb.inCore ? 'Center City Core meter zone' : curb.inArea ? 'Center City meter zone' : ''),
    // snow and event check (web search, inside Claude only)
    alerts: {
      snow: 'Has the City of Philadelphia declared a snow emergency that is in effect now or announced for the next 48 hours?',
      events:
        'Which Eagles, Phillies, Sixers, Flyers or Union home games, or major events, are scheduled at Lincoln Financial Field, Citizens Bank Park, Xfinity Mobile Arena (formerly Wells Fargo Center) or Subaru Park in the next 7 days?',
      venueNote:
        'Expect heavy traffic and full lots around the sports complex. Event no-parking signs go up on some nearby streets; follow them.',
      pastStorms:
        'In the January and February 2026 snow emergencies the PPA charged $5 for 24 hours at six Center City garages and stopped ticketing meters and time limits, but still ticketed and towed on snow routes. Check philapark.org for this storm.',
    },
  },

  nyc: {
    id: 'nyc',
    name: 'New York City (Manhattan)',
    short: 'NYC',
    center: [-73.985, 40.755],
    zoom: 13.4,
    bounds: [
      [-74.3, 40.5],
      [-73.65, 40.95],
    ],
    example: '200 W 57 St',
    tries: [
      ['200 W 57 St', 'Midtown', 'W 57th St at 7th Ave'],
      ['100 E 10 St', 'East Village', 'E 10th St'],
    ],
    exact:
      'Every curb answer comes from NYC DOT’s inventory of current street signs. Each sign is placed by its position and arrow, so the curb between two poles gets the rules pointing at it. Meter prices come from DOT’s ParkNYC block faces. Street cleaning is off on the official Alternate Side Parking holidays, and meters are off on Sundays and major legal holidays.',
    sources:
      'Sources: NYC Open Data (DOT parking regulation signs, ParkNYC meter block faces, street centerline), NYC DOT 2026 and 2027 Alternate Side Parking calendars, and NYC311 meter rules. Downloaded December 14, 2026. About 3,900 Manhattan signs have no position in DOT’s data and aren’t shown.',
    stats: (data, segs) => [
      ['52,427', 'signs placed on the curb'],
      ['50,690', 'curb stretches'],
      [segs.filter(segment => segment.meters).length.toLocaleString(), 'blocks with meter rates'],
      ['2026–27', 'street-cleaning holidays'],
    ],
    presets: [],
    pay: {
      name: 'ParkNYC',
      url: 'https://www.parknyc.com/',
      note: 'ParkNYC is the city’s meter app. App and meter payments don’t carry over to each other.',
    },
    book: BOOK,
    law: {
      text: 'Within 15 ft of a hydrant; in a crosswalk or intersection; in front of a driveway; in a bus stop; double parked; on a sidewalk.',
      src: 'NYC Traffic Rules §4-08',
    },
    garages: {
      g: 'Garage',
      l: 'Municipal lot',
      link: 'Details',
      note: 'Private garages don’t publish rates as open data, so they aren’t on this map. The booking sites list many of them.',
    },
    snow: false,
    cleaning: null, // street cleaning comes from the signs themselves (flag 'asp')
    holiday: (clock, state) =>
      state.metered && NYC_MLH.has(clock.ymd) ? 'Free: major legal holiday, meters aren’t in effect' : null,
    suspended: (flag, clock) => (flag === 'asp' && NYC_ASP.has(clock.ymd)) || (flag === 'meter' && NYC_MLH.has(clock.ymd)),
    rate: (ctx, band) => ({
      text: band[5] || `${money2(band[4])} first hour`,
      perHour: band[4] / 100,
      src: 'NYC DOT ParkNYC block-face rates, updated December 2026',
    }),
    /** NYC charges more for later hours: "$5.50 1st hr / $9.00 2nd hr / $5.50 more" -> 5.50, 9.00, then 5.50 an hour. */
    stayCost(ctx, band, mins) {
      const tiers = ((band[5] || '').match(/\d+\.\d\d/g) || [band[4] / 100]).map(Number);
      let cost = 0;
      for (let hour = 0; hour * 60 < mins; hour++)
        cost += tiers[Math.min(hour, tiers.length - 1)] * Math.min(1, (mins - hour * 60) / 60);
      return cost;
    },
    meterLine: {
      src: 'NYC DOT ParkNYC block faces (hours, limit and passenger rate).',
      tag: ['hi', 'High: DOT data, updated December 2026'],
      none: null,
    },
    signLine: {
      src: 'NYC DOT sign inventory, every current sign, updated December 14, 2026',
      tag: ['hi', 'High: placed by sign position and arrows'],
    },
    curbMap: null,
    closurePermitUrl: null,
    permitLine: () => null,
    permitVerdict: () => '',
    unknown: curb =>
      curb.zone
        ? ['temporary signs for film shoots, moves or events', 'signs missing from DOT’s inventory']
        : ['every sign on this curb: none are on record here'],
    zoneNote: () => '',
    alerts: {
      snow: 'Has New York City suspended Alternate Side Parking or declared a snow emergency (no parking on snow emergency routes) for today or the next 48 hours?',
      events:
        'Which major events are scheduled at Madison Square Garden, Yankee Stadium, Citi Field, or other large Manhattan venues in the next 7 days?',
      venueNote: 'Streets around big venues fill up early and some get event no-standing signs.',
      pastStorms: 'NYC posts suspensions on @NYCASP and nyc.gov. Snow emergency routes are signed on the street.',
    },
  },

  pgh: {
    id: 'pgh',
    name: 'Pittsburgh',
    short: 'Pittsburgh',
    center: [-79.99, 40.443],
    zoom: 13.4,
    bounds: [
      [-80.25, 40.3],
      [-79.75, 40.6],
    ],
    example: '3700 Forbes Ave',
    tries: [
      ['3700 Forbes Ave', 'Oakland', '3700 Forbes Ave'],
      ['2000 Penn Ave', 'Strip District', '2000 Penn Ave'],
    ],
    exact:
      'Pittsburgh doesn’t publish sign-by-sign data. Answers come from the Parking Authority’s metered streets and current payment points, its published meter hours (including the late-night South Side and Lawrenceville districts) and holidays, meter-area rates, and the residential permit areas. Anything else, like loading zones or sweeping days, is marked unknown.',
    sources:
      'Sources: Western Pennsylvania Regional Data Center (city street centerlines, metered streets, meter areas, current payment points, pay stations, residential permit parking areas), downloaded December 14, 2026. Meter hours, holidays and garage rates: Pittsburgh Parking Authority website, checked December 14, 2026.',
    stats: (data, segs) => [
      [segs.filter(segment => segment.meters).length.toLocaleString(), 'metered blocks'],
      [segs.filter(segment => segment.permit).length.toLocaleString(), 'permit-area blocks'],
      [data.garages.length, 'Parking Authority garages and lots'],
      ['25', 'meter areas with rates'],
    ],
    presets: [],
    pay: {
      name: 'ParkMobile',
      url: 'https://parkmobile.io/',
      note: 'Pittsburgh meters take ParkMobile or the pay station on the block.',
    },
    book: BOOK,
    law: PA_LAW,
    garages: {
      g: 'Garage',
      l: 'Pittsburgh Parking Authority lot',
      link: 'Parking Authority',
      note: 'Garage rates are from each Parking Authority garage page, checked December 14, 2026. Lot rates come from the city’s pay-station records, last edited in 2018. Private garages don’t publish rates as open data, so they aren’t on this map.',
    },
    snow: false,
    cleaning: null, // sweeping routes exist but their schedule isn't published as data
    holiday: (clock, state) => {
      const name = state.metered && PGH_METER_HOLIDAYS.get(clock.ymd);
      return name ? `Free: ${name}, the Parking Authority doesn’t enforce meters` : null;
    },
    suspended: () => false,
    /* Pittsburgh meter bands carry two extra fields:
       band[6] = hours district ('standard', 'south-side', 'lawrenceville');
       band[7] = 'odd' | 'even' when a current payment point names this side of the block, else ''. */
    rate(ctx, band) {
      const district = PGH_DISTRICTS[band[6]];
      if (!band[4])
        return {
          text: band[5] || 'Dynamic pricing',
          perHour: 0,
          src:
            band[5] && band[5] !== 'Dynamic pricing'
              ? 'The city’s meter areas have no rate for this block.'
              : 'This area uses demand pricing; the meter shows the rate.',
        };
      return {
        text: `${money2(band[4])}/hr`,
        perHour: band[4] / 100,
        src: district
          ? `Base rate from the meter areas (Nov 2026). The ${district} can price by demand, so the meter shows the current rate.`
          : 'Pittsburgh Parking Authority meter areas, updated November 2026',
      };
    },
    meterLine: {
      src: 'Hours from the Parking Authority’s meter policy (checked Dec 2026); time limits from pay-station records (2018).',
      tag: ['md', 'Medium: check the meter'],
      none: null,
      /** Pittsburgh knows the side only where a current payment point names it. */
      forCurb(curb) {
        const side = curb.meters[0][7];
        return side
          ? {
              heading: 'Meters on this side',
              src: `${this.src} A current payment point covers the ${side}-numbered side of this block.`,
              tag: ['hi', 'High: current payment point'],
            }
          : {
              heading: 'Meters on this block',
              src: `${this.src} The data doesn’t say which side of the street the meters are on.`,
              tag: this.tag,
            };
      },
    },
    signLine: { src: 'Rush-hour rules from pay-station records (2018)', tag: ['md', 'Medium: record from 2018'] },
    curbMap: null,
    closurePermitUrl: null,
    /** Pittsburgh permit entries are [area, 'B', spans for cars without a permit, grace minutes, neighborhood]. */
    permitLine(segment) {
      const permit = segment.permit;
      return {
        text: `Area ${permit[0]}${permit[4] ? ' (' + permit[4] + ')' : ''}. ${permit[2] && permit[2].length ? 'Cars without that permit: ' + (permit[3] ? durationText(permit[3]) + ' limit, ' : '') + permit[2].map(spanText).join('; ') + '.' : 'Hours aren’t in the data.'}`,
        src: 'City residential permit parking areas',
        tag: ['md', 'Medium: the area map covers whole blocks'],
      };
    },
    permitVerdict: segment =>
      `Area ${segment.permit[0]} permit holders can stay. Everyone else gets ${segment.permit[3] ? durationText(segment.permit[3]).replace('-hour', ' hour') + (segment.permit[3] > 60 ? 's' : '') : 'the posted time'}.`,
    unknown(curb) {
      const unknown = ['loading zones', 'no-parking signs', 'street-sweeping days'];
      if (!curb.meters) unknown.push('meters');
      unknown.push('temporary signs for events');
      return unknown;
    },
    zoneNote: () => '',
    alerts: {
      snow: 'Has the City of Pittsburgh announced any parking restrictions, snow emergency, or street closures affecting parking for today or the next 48 hours?',
      events:
        'Which Steelers, Pirates, Penguins or major events are scheduled at Acrisure Stadium, PNC Park or PPG Paints Arena in the next 7 days?',
      venueNote: 'North Shore and Downtown lots fill and charge event rates on game days.',
      pastStorms: '',
    },
  },
};

/* The city in use: #nyc in the address, else the last one picked, else Philadelphia. */
const CITY = (() => {
  const fromHash = location.hash.slice(1),
    saved = storage.get('pp-city');
  return CITIES[fromHash] || CITIES[saved] || CITIES.phl;
})();
const NOPARK = new Set([1, 9, 10]); // road classes with no parking: highways, ramps, bridges
