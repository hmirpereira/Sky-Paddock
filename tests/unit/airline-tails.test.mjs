import { test } from 'node:test';
import assert from 'node:assert/strict';
import AIRLINE_TAILS, { tailCode } from '../../server/scripts/modules/utils/airline-tails.mjs';

const PAIRS = Object.fromEntries('LH DLH,LX SWR,OS AUA,4Y OCN,SN BEL,EW EWG,AZ ITY,TP TAP,KL KLM,UA UAL,EC EJU,U2 EZY,DS EZS,FR RYR,IB IBE,TO TVF,HV TRA,V7 VOE'
	.split(',').map((pair) => pair.split(' ')));

test('every airline with a tail is found by its callsign when the service gives no IATA code', () => {
	assert.deepEqual(Object.keys(PAIRS), AIRLINE_TAILS);
	Object.entries(PAIRS).forEach(([iata, icao]) => assert.equal(tailCode(null, `${icao}81AA`), iata));
});

test('the IATA code of the service wins, and an airline without a tail has none', () => {
	assert.equal(tailCode('LH', 'VOE81AA'), 'LH');
	assert.equal(tailCode(null, 'XXX123'), null);
	assert.equal(tailCode(undefined, undefined), null);
});
