import { Socket } from 'node:net';
import { after } from 'node:test';
let attempted = false;
function denied() {
  attempted = true;
  throw new Error('External network disabled in local tests');
}
Socket.prototype.connect = denied;
globalThis.fetch = denied;
after(() => {
  if (attempted) denied();
});
