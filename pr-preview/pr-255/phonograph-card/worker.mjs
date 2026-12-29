import { readCard, toGrey } from './reader.mjs';

onmessage = ({ data: { id, rgba, width, height } }) => postMessage({ id, result: readCard(toGrey(rgba, width, height)) });
