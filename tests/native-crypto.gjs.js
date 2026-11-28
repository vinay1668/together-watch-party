// Test-only WebCrypto surface backed by GLib SHA-256/HMAC. This lets the
// production protocol run with real cryptographic calculations on GJS. It is
// not a browser/WebCrypto compatibility test and is never packaged.
import GLib from 'gi://GLib';
function bytes(hex) {return new Uint8Array(hex.match(/../g).map(v=>parseInt(v,16))).buffer;}
globalThis.crypto={
  getRandomValues(array){for(let i=0;i<array.length;i++)array[i]=GLib.random_int()&255;return array;},
  subtle:{
    async digest(algorithm,data){if(algorithm!=='SHA-256')throw new Error('Unexpected algorithm');return bytes(GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256,data));},
    async importKey(format,key){if(format!=='raw')throw new Error('Unexpected key format');return key;},
    async sign(algorithm,key,data){if(algorithm!=='HMAC')throw new Error('Unexpected algorithm');return bytes(GLib.compute_hmac_for_data(GLib.ChecksumType.SHA256,key,data));}
  }
};
await import('./transport.test.js');
