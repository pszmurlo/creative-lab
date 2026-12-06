// Sun position for pages that draw the sun: Paper Sundial, Morning Slip and The Bench (shared/bench.js, which also loads it in Node tests).
// Spencer (1971) declination and equation of time, accurate to a minute or so, which is all paper can show.
(() => {
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // doy: day of the year, 1–366
  function ephemeris(doy) {
    const g = 2 * Math.PI * (doy - 1) / 365;
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    return { decl, declDeg: decl * DEG, eot };
  }
  // The sun at a clock time (minutes after midnight) on a clock whose meridian is mer degrees (15 per hour ahead of UTC).
  // Returns the east/north/up unit vector, altitude and azimuth in degrees, and the solar time it corresponds to
  function solarPos(lat, lon, mer, doy, clockMins) {
    const { decl, declDeg, eot } = ephemeris(doy), solarMins = ((clockMins + 4 * (lon - mer) + eot) % 1440 + 1440) % 1440;
    const H = (solarMins / 60 - 12) * 15 * RAD, phi = lat * RAD;
    const sE = -Math.cos(decl) * Math.sin(H), sN = Math.cos(phi) * Math.sin(decl) - Math.sin(phi) * Math.cos(decl) * Math.cos(H);
    const sU = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
    return { decl, declDeg, eot, solarMins, clockMins, sE, sN, sU, alt: Math.asin(clamp(sU, -1, 1)) * DEG, az: (Math.atan2(sE, sN) * DEG + 360) % 360 };
  }
  // Sunrise and sunset on that clock, when the sun's upper edge crosses the horizon (−0.833° with refraction).
  // { rise, set, noon, noonAlt, length } in minutes; rise and set are null in polar day or night, with polar set to 'day' or 'night'
  function sunTimes(lat, lon, mer, doy) {
    const { decl, eot } = ephemeris(doy), phi = lat * RAD;
    const noon = 720 - 4 * (lon - mer) - eot;
    const noonAlt = 90 - Math.abs(lat - decl * DEG);
    const cosH = (Math.sin(-0.833 * RAD) - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl));
    if (cosH >= 1) return { rise: null, set: null, noon, noonAlt, length: 0, polar: 'night' };
    if (cosH <= -1) return { rise: null, set: null, noon, noonAlt, length: 1440, polar: 'day' };
    const half = Math.acos(cosH) * DEG * 4;
    return { rise: noon - half, set: noon + half, noon, noonAlt, length: 2 * half, polar: null };
  }
  const api = { ephemeris, solarPos, sunTimes };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.Solar = api;
})();
