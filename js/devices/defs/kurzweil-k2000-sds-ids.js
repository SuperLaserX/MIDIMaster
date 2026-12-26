// Sample numbers in Sample Dumps to and from the K2000 (OS 3.87J: 0x17BDFA receives, 0x17CA34 answers requests).

/**
 * Sample number to put in an SDS header so the K2000 stores the sample at `id`.
 * Firmware 3.87 stores an incoming sample at number + 1, adds 200 when that is below
 * 200, and uses the first free ID from 200 when the number is 0. IDs below 200 cannot
 * be reached by SDS.
 */
export function sdsNumberForId(id) { return Math.max(199, Math.min(998, id - 1)); }

/**
 * Sample number that asks for one part of sample `id`: the K2000 sends number + 1 here too (+200 when that is below 200),
 * so samples below 200 cannot be asked for. Bits 10-13: the part (1 is the right side of a stereo sample).
 */
export function sdsRequestNumber(id, part = 0) {
  if (id < 200) throw new Error(`The K2000 sends only samples from ID 200 up; ${id} has to be moved first.`);
  return ((id - 1) & 0x3ff) | ((part & 0x0f) << 10);
}

/** The sample a dump request with this number gets: {id, part}. */
export function sdsRequested(number) {
  const id = (number & 0x3ff) + 1;
  return { id: id < 200 ? id + 200 : id, part: (number >> 10) & 0x0f };
}

/** Where the K2000 stores an incoming SDS sample: the firmware rule above. */
export function sdsIdForNumber(number, isUsed = () => false) {
  let id = (number & 0x3ff) + 1;
  if (id === 1) {
    id = 200;
    while (isUsed(id) && id < 999) id++;
    return id;
  }
  if (id < 200) id += 200;
  return id;
}
