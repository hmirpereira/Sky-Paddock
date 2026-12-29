// the airlines that have a tail picture (images/airlines/<IATA code>.png): the screens that do not ask for the file by trial ask only for these
const AIRLINE_TAILS = ['LH', 'LX', 'OS', '4Y', 'SN', 'EW', 'AZ', 'TP', 'KL', 'UA', 'EC', 'U2', 'DS', 'FR', 'IB', 'TO', 'HV', 'V7'];

// the same airlines by the ICAO code that starts a callsign (VOE81AA): the route service sometimes knows the airline (Volotea) but gives no IATA code
const ICAO_CODES = 'DLH SWR AUA OCN BEL EWG ITY TAP KLM UAL EJU EZY EZS RYR IBE TVF TRA VOE'.split(' '); // in the order of AIRLINE_TAILS

// the IATA code of the airline that has a tail picture, from the code the service gave or else from the callsign; null when there is none
const tailCode = (iata, callsign) => {
	if (AIRLINE_TAILS.includes(iata)) return iata;
	const icao = /^([A-Z]{3})\d/.exec(callsign ?? '')?.[1];
	const at = ICAO_CODES.indexOf(icao);
	// Ryanair UK flies with the Ryanair tail
	if (icao === 'RUK') return 'FR';
	return at < 0 ? null : AIRLINE_TAILS[at];
};

export { tailCode };
export default AIRLINE_TAILS;
