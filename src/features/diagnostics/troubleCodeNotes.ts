import type { TroubleCodeNote } from "./explain";

/*
 * Plain-language notes for common generic (SAE J2012) trouble codes, written by the app's owners
 * (legacy src/constants/troubleCodeDefinitions.ts, wording unchanged). Only codes whose meaning
 * is the same on every make are listed. No chassis (C) codes are: the wheel-speed numbering
 * differs between the SAE list and some makes, and naming the wrong wheel is worse than naming
 * none. A manufacturer-specific code (P1xxx, B1xxx ...) means something different per brand, so
 * it is never guessed at; explain.ts says how those and unlisted codes are described. `parts`
 * lists what most often fixes the code, most common first: a starting point for a mechanic, not a
 * diagnosis, since the same code can come from a cheap hose or an expensive module.
 */

/** Parts lists several codes share. */
const camParts = ["Camshaft position sensor", "Camshaft sensor wiring"];
const catParts = [
  "Catalytic converter",
  "Downstream oxygen sensor (rule this out first; it is far cheaper)",
  "Exhaust leak ahead of the sensor",
];
const crankParts = ["Crankshaft position sensor", "Crankshaft sensor wiring"];
const ectParts = ["Engine coolant temperature sensor", "Coolant temperature sensor wiring"];
const egrParts = [
  "EGR valve (often clogged with carbon)",
  "Clogged EGR passages",
  "EGR pressure (DPFE) sensor",
];
const evapSmallLeak = ["Gas cap (loose or worn seal)", "Cracked EVAP hose", "EVAP purge valve"];
const fuelTankPressure = ["Fuel tank pressure sensor", "Fuel tank pressure sensor wiring"];
const iatParts = ["Intake air temperature (IAT) sensor", "IAT sensor wiring"];
const knockParts = ["Knock sensor", "Knock sensor wiring"];
const leanParts = [
  "Vacuum leak (cracked intake hose or gasket)",
  "Mass airflow (MAF) sensor",
  "Fuel pump or clogged fuel filter",
  "Fuel injectors",
];
const lostCommParts = [
  "Wiring or connector on the vehicle network",
  "Weak battery or poor ground",
  "The module that stopped answering",
];
const mafParts = [
  "Mass airflow (MAF) sensor (cleaning it sometimes fixes this)",
  "Intake air leak after the MAF sensor",
  "Air filter",
];
const mapParts = ["Manifold absolute pressure (MAP) sensor", "Vacuum hose to the MAP sensor"];
const richParts = [
  "Mass airflow (MAF) sensor",
  "Leaking fuel injector",
  "Fuel pressure regulator",
  "Upstream oxygen sensor",
];
const shiftSolenoidParts = [
  "Transmission fluid (low or burnt)",
  "Shift solenoid",
  "Transmission wiring harness",
];
const speedSensorParts = ["Transmission speed sensor", "Speed sensor wiring"];
const tpsParts = ["Throttle position sensor / throttle body", "Throttle body wiring"];
const vvtParts = [
  "Engine oil (low or overdue for a change)",
  "Camshaft oil control (VVT) solenoid",
  "Timing chain and tensioner",
];
const camCrankCorrelationParts = [
  "Timing chain or belt and tensioner",
  "Camshaft position sensor",
  "Crankshaft position sensor",
];

/** The note for each listed code, keyed by code. */
export const troubleCodeNotes: Readonly<Record<string, TroubleCodeNote>> = {
  P0010: {
    title: "Intake camshaft actuator circuit (bank 1)",
    meaning: "The computer can't control the valve-timing solenoid on the intake camshaft.",
    parts: ["Camshaft oil control (VVT) solenoid", "Solenoid wiring"],
    severity: "medium",
  },
  P0011: {
    title: "Intake camshaft timing over-advanced (bank 1)",
    meaning:
      "Variable valve timing isn't reaching the position the computer asked for, often from oil problems.",
    parts: vvtParts,
    severity: "medium",
  },
  P0012: {
    title: "Intake camshaft timing over-retarded (bank 1)",
    meaning:
      "Variable valve timing isn't reaching the position the computer asked for, often from oil problems.",
    parts: vvtParts,
    severity: "medium",
  },
  P0014: {
    title: "Exhaust camshaft timing over-advanced (bank 1)",
    meaning: "Variable valve timing on the exhaust camshaft isn't where the computer expects.",
    parts: vvtParts,
    severity: "medium",
  },
  P0016: {
    title: "Crankshaft/camshaft position correlation",
    meaning:
      "The engine computer sees the camshaft and crankshaft out of step, which usually means the timing chain or belt has stretched or jumped.",
    parts: camCrankCorrelationParts,
    severity: "high",
  },
  P0017: {
    title: "Crankshaft/camshaft position correlation",
    meaning:
      "The engine computer sees the camshaft and crankshaft out of step, which usually means the timing chain or belt has stretched or jumped.",
    parts: camCrankCorrelationParts,
    severity: "high",
  },
  P0018: {
    title: "Crankshaft/camshaft position correlation",
    meaning:
      "The engine computer sees the camshaft and crankshaft out of step, which usually means the timing chain or belt has stretched or jumped.",
    parts: camCrankCorrelationParts,
    severity: "high",
  },
  P0019: {
    title: "Crankshaft/camshaft position correlation",
    meaning:
      "The engine computer sees the camshaft and crankshaft out of step, which usually means the timing chain or belt has stretched or jumped.",
    parts: camCrankCorrelationParts,
    severity: "high",
  },
  P0021: {
    title: "Intake camshaft timing over-advanced (bank 2)",
    meaning:
      "Variable valve timing on the second bank isn't reaching the position the computer asked for, often from oil problems.",
    parts: vvtParts,
    severity: "medium",
  },
  P0030: {
    title: "Oxygen sensor heater control circuit (bank 1, sensor 1)",
    meaning:
      "The heater that brings the upstream oxygen sensor up to temperature isn't working, so fuel control runs less precisely after a cold start.",
    parts: ["Upstream oxygen sensor (bank 1, sensor 1)", "O2 sensor heater fuse", "Sensor wiring"],
    severity: "low",
  },
  P0068: {
    title: "Manifold pressure / airflow / throttle position mismatch",
    meaning:
      "The airflow, manifold pressure and throttle readings don't agree, which usually points to unmetered air.",
    parts: ["Vacuum leak", "Mass airflow (MAF) sensor", "Throttle body"],
    severity: "medium",
  },
  P0087: {
    title: "Fuel rail pressure too low",
    meaning:
      "The engine isn't getting the fuel pressure it needs, which can cause hesitation or stalling.",
    parts: ["Fuel filter", "Fuel pump", "Fuel pressure sensor"],
    severity: "high",
  },
  P0088: {
    title: "Fuel rail pressure too high",
    meaning: "Fuel pressure is above what the computer commanded.",
    parts: ["Fuel pressure regulator", "Fuel pressure sensor"],
    severity: "high",
  },
  P0100: {
    title: "Mass airflow sensor circuit",
    meaning: "The airflow sensor signal is missing or out of range.",
    parts: mafParts,
    severity: "medium",
  },
  P0101: {
    title: "Mass airflow sensor range/performance",
    meaning: "The airflow sensor reading doesn't match what the engine should be breathing.",
    parts: mafParts,
    severity: "medium",
  },
  P0102: {
    title: "Mass airflow sensor circuit low",
    meaning: "The airflow sensor is reading less than possible.",
    parts: mafParts,
    severity: "medium",
  },
  P0103: {
    title: "Mass airflow sensor circuit high",
    meaning: "The airflow sensor is reading more than possible.",
    parts: mafParts,
    severity: "medium",
  },
  P0106: {
    title: "Manifold pressure sensor range/performance",
    meaning: "The MAP sensor reading doesn't make sense for how the engine is running.",
    parts: mapParts,
    severity: "medium",
  },
  P0107: {
    title: "Manifold pressure sensor circuit low",
    meaning: "The MAP sensor signal is lower than possible.",
    parts: mapParts,
    severity: "medium",
  },
  P0108: {
    title: "Manifold pressure sensor circuit high",
    meaning: "The MAP sensor signal is higher than possible.",
    parts: mapParts,
    severity: "medium",
  },
  P0110: {
    title: "Intake air temperature sensor circuit",
    meaning: "The intake air temperature reading is missing or invalid.",
    parts: iatParts,
    severity: "low",
  },
  P0112: {
    title: "Intake air temperature sensor circuit low",
    meaning: "The intake air temperature sensor reads impossibly hot.",
    parts: iatParts,
    severity: "low",
  },
  P0113: {
    title: "Intake air temperature sensor circuit high",
    meaning: "The intake air temperature sensor reads impossibly cold, often an unplugged sensor.",
    parts: iatParts,
    severity: "low",
  },
  P0115: {
    title: "Engine coolant temperature sensor circuit",
    meaning: "The coolant temperature reading is missing or invalid.",
    parts: ectParts,
    severity: "medium",
  },
  P0116: {
    title: "Engine coolant temperature sensor range/performance",
    meaning:
      "The coolant temperature reading doesn't change the way it should as the engine warms.",
    parts: ["Thermostat", "Engine coolant temperature sensor", "Coolant temperature sensor wiring"],
    severity: "medium",
  },
  P0117: {
    title: "Engine coolant temperature sensor circuit low",
    meaning: "The coolant sensor reads impossibly hot.",
    parts: ectParts,
    severity: "medium",
  },
  P0118: {
    title: "Engine coolant temperature sensor circuit high",
    meaning: "The coolant sensor reads impossibly cold, often an unplugged sensor.",
    parts: ectParts,
    severity: "medium",
  },
  P0120: {
    title: "Throttle position sensor circuit",
    meaning: "The throttle position signal is missing or invalid.",
    parts: tpsParts,
    severity: "medium",
  },
  P0121: {
    title: "Throttle position sensor range/performance",
    meaning: "The throttle position reading doesn't match the other engine readings.",
    parts: tpsParts,
    severity: "medium",
  },
  P0122: {
    title: "Throttle position sensor circuit low",
    meaning: "The throttle position signal is lower than possible.",
    parts: tpsParts,
    severity: "medium",
  },
  P0123: {
    title: "Throttle position sensor circuit high",
    meaning: "The throttle position signal is higher than possible.",
    parts: tpsParts,
    severity: "medium",
  },
  P0125: {
    title: "Engine too cool for closed-loop fuel control",
    meaning:
      "The engine is taking too long to warm up, so the computer can't switch to normal fuel control.",
    parts: ["Thermostat (stuck open)", "Engine coolant temperature sensor"],
    severity: "low",
  },
  P0128: {
    title: "Coolant below thermostat regulating temperature",
    meaning:
      "The engine isn't reaching normal operating temperature, almost always a thermostat stuck open.",
    parts: ["Thermostat", "Engine coolant temperature sensor"],
    severity: "low",
  },
  P0171: {
    title: "System too lean (bank 1)",
    meaning:
      "The engine is getting too much air or too little fuel, and the computer has run out of room to correct it.",
    parts: leanParts,
    severity: "medium",
  },
  P0172: {
    title: "System too rich (bank 1)",
    meaning:
      "The engine is getting too much fuel or too little air, and the computer has run out of room to correct it.",
    parts: richParts,
    severity: "medium",
  },
  P0174: {
    title: "System too lean (bank 2)",
    meaning: "The engine is getting too much air or too little fuel on the second cylinder bank.",
    parts: leanParts,
    severity: "medium",
  },
  P0175: {
    title: "System too rich (bank 2)",
    meaning: "The engine is getting too much fuel or too little air on the second cylinder bank.",
    parts: richParts,
    severity: "medium",
  },
  P0191: {
    title: "Fuel rail pressure sensor range/performance",
    meaning: "The fuel pressure reading doesn't match what the computer expects.",
    parts: ["Fuel rail pressure sensor", "Fuel pump"],
    severity: "medium",
  },
  P0217: {
    title: "Engine overheating",
    meaning: "The engine coolant temperature has gone above its safe limit.",
    parts: ["Coolant (low level or leak)", "Thermostat", "Water pump", "Radiator cooling fan"],
    severity: "high",
  },
  P0218: {
    title: "Transmission fluid overheating",
    meaning: "The transmission fluid is hotter than its safe limit.",
    parts: ["Transmission fluid", "Transmission cooler or lines"],
    severity: "high",
  },
  P0219: {
    title: "Engine overspeed",
    meaning: "The engine was revved past its limit (a missed downshift, for example).",
    parts: ["Usually no part: confirm how it happened"],
    severity: "medium",
  },
  P0221: {
    title: "Throttle position sensor B range/performance",
    meaning: "The second throttle position signal disagrees with the first.",
    parts: ["Throttle body", "Throttle body wiring"],
    severity: "medium",
  },
  P0230: {
    title: "Fuel pump primary circuit",
    meaning:
      "The computer can't control the fuel pump circuit, which can leave the car unable to start.",
    parts: ["Fuel pump relay", "Fuel pump", "Fuel pump wiring"],
    severity: "high",
  },
  P0234: {
    title: "Turbocharger overboost",
    meaning: "Boost pressure went higher than the computer allows.",
    parts: ["Turbo wastegate or actuator", "Boost control solenoid", "Boost pressure sensor"],
    severity: "high",
  },
  P0299: {
    title: "Turbocharger underboost",
    meaning: "The turbo isn't producing the boost pressure the computer asked for.",
    parts: [
      "Boost leak (intercooler hose or clamp)",
      "Turbo wastegate or actuator",
      "Turbocharger",
    ],
    severity: "medium",
  },
  P0325: {
    title: "Knock sensor 1 circuit (bank 1)",
    meaning:
      "The knock sensor signal is missing or invalid, so the engine may run with less power to stay safe.",
    parts: knockParts,
    severity: "low",
  },
  P0327: {
    title: "Knock sensor 1 circuit low (bank 1)",
    meaning: "The knock sensor signal is weaker than expected.",
    parts: knockParts,
    severity: "low",
  },
  P0328: {
    title: "Knock sensor 1 circuit high (bank 1)",
    meaning: "The knock sensor signal is stronger than expected.",
    parts: knockParts,
    severity: "low",
  },
  P0330: {
    title: "Knock sensor 2 circuit (bank 2)",
    meaning: "The second knock sensor signal is missing or invalid.",
    parts: knockParts,
    severity: "low",
  },
  P0332: {
    title: "Knock sensor 2 circuit low (bank 2)",
    meaning: "The second knock sensor signal is weaker than expected.",
    parts: knockParts,
    severity: "low",
  },
  P0335: {
    title: "Crankshaft position sensor A circuit",
    meaning:
      "The computer has lost the crankshaft position signal, which can cause stalling or a no-start.",
    parts: crankParts,
    severity: "high",
  },
  P0336: {
    title: "Crankshaft position sensor A range/performance",
    meaning: "The crankshaft position signal is erratic.",
    parts: ["Crankshaft position sensor", "Crankshaft sensor wiring", "Crankshaft reluctor ring"],
    severity: "high",
  },
  P0340: {
    title: "Camshaft position sensor A circuit (bank 1)",
    meaning: "The camshaft position signal is missing.",
    parts: camParts,
    severity: "medium",
  },
  P0341: {
    title: "Camshaft position sensor A range/performance (bank 1)",
    meaning: "The camshaft position signal is erratic.",
    parts: ["Camshaft position sensor", "Camshaft sensor wiring", "Timing chain or belt"],
    severity: "medium",
  },
  P0344: {
    title: "Camshaft position sensor A intermittent (bank 1)",
    meaning: "The camshaft position signal drops in and out.",
    parts: camParts,
    severity: "medium",
  },
  P0345: {
    title: "Camshaft position sensor A circuit (bank 2)",
    meaning: "The camshaft position signal on the second bank is missing.",
    parts: camParts,
    severity: "medium",
  },
  P0365: {
    title: "Camshaft position sensor B circuit (bank 1)",
    meaning: "The exhaust camshaft position signal is missing.",
    parts: camParts,
    severity: "medium",
  },
  P0366: {
    title: "Camshaft position sensor B range/performance (bank 1)",
    meaning: "The exhaust camshaft position signal is erratic.",
    parts: camParts,
    severity: "medium",
  },
  P0380: {
    title: "Glow plug/heater circuit A",
    meaning: "A diesel glow plug circuit isn't working, which makes cold starts hard.",
    parts: ["Glow plug", "Glow plug relay or module"],
    severity: "medium",
  },
  P0400: {
    title: "EGR flow malfunction",
    meaning: "Exhaust gas recirculation flow isn't what the computer expects.",
    parts: egrParts,
    severity: "medium",
  },
  P0401: {
    title: "EGR flow insufficient",
    meaning: "Too little exhaust gas is being recirculated, usually from carbon buildup.",
    parts: egrParts,
    severity: "medium",
  },
  P0402: {
    title: "EGR flow excessive",
    meaning: "Too much exhaust gas is being recirculated, often an EGR valve stuck open.",
    parts: egrParts,
    severity: "medium",
  },
  P0403: {
    title: "EGR control circuit",
    meaning: "The computer can't drive the EGR valve.",
    parts: ["EGR valve", "EGR valve wiring"],
    severity: "medium",
  },
  P0404: {
    title: "EGR control circuit range/performance",
    meaning: "The EGR valve isn't moving the way it was commanded.",
    parts: ["EGR valve", "EGR valve position sensor"],
    severity: "medium",
  },
  P0410: {
    title: "Secondary air injection system",
    meaning: "The emissions air pump system isn't working.",
    parts: ["Secondary air pump", "Secondary air check valve", "Air pump relay"],
    severity: "low",
  },
  P0411: {
    title: "Secondary air injection incorrect flow",
    meaning: "The emissions air pump isn't moving the right amount of air.",
    parts: ["Secondary air check valve", "Secondary air pump"],
    severity: "low",
  },
  P0420: {
    title: "Catalytic converter efficiency below threshold (bank 1)",
    meaning: "The catalytic converter isn't cleaning the exhaust as well as it should.",
    parts: catParts,
    severity: "medium",
  },
  P0430: {
    title: "Catalytic converter efficiency below threshold (bank 2)",
    meaning:
      "The catalytic converter on the second bank isn't cleaning the exhaust as well as it should.",
    parts: catParts,
    severity: "medium",
  },
  P0440: {
    title: "Evaporative emission system malfunction",
    meaning: "The system that traps fuel vapor has a fault.",
    parts: ["Gas cap", "EVAP purge valve", "EVAP vent valve"],
    severity: "low",
  },
  P0441: {
    title: "Evaporative emission incorrect purge flow",
    meaning: "Fuel vapor isn't flowing from the canister to the engine as expected.",
    parts: ["EVAP purge valve", "EVAP hoses"],
    severity: "low",
  },
  P0442: {
    title: "Evaporative emission small leak",
    meaning: "There's a small leak in the fuel vapor system, often just the gas cap.",
    parts: evapSmallLeak,
    severity: "low",
  },
  P0443: {
    title: "Evaporative emission purge valve circuit",
    meaning: "The computer can't drive the EVAP purge valve.",
    parts: ["EVAP purge valve", "Purge valve wiring"],
    severity: "low",
  },
  P0446: {
    title: "Evaporative emission vent control circuit",
    meaning: "The EVAP vent valve isn't working.",
    parts: ["EVAP vent valve", "Charcoal canister"],
    severity: "low",
  },
  P0449: {
    title: "Evaporative emission vent valve circuit",
    meaning: "The computer can't drive the EVAP vent valve.",
    parts: ["EVAP vent valve", "Vent valve wiring"],
    severity: "low",
  },
  P0451: {
    title: "Fuel tank pressure sensor range/performance",
    meaning: "The fuel tank pressure reading doesn't make sense.",
    parts: fuelTankPressure,
    severity: "low",
  },
  P0452: {
    title: "Fuel tank pressure sensor circuit low",
    meaning: "The fuel tank pressure signal is lower than possible.",
    parts: fuelTankPressure,
    severity: "low",
  },
  P0453: {
    title: "Fuel tank pressure sensor circuit high",
    meaning: "The fuel tank pressure signal is higher than possible.",
    parts: fuelTankPressure,
    severity: "low",
  },
  P0455: {
    title: "Evaporative emission large leak",
    meaning:
      "There's a large leak in the fuel vapor system; check that the gas cap is on and clicked tight.",
    parts: [
      "Gas cap (missing or loose)",
      "Disconnected or cracked EVAP hose",
      "EVAP purge or vent valve",
    ],
    severity: "low",
  },
  P0456: {
    title: "Evaporative emission very small leak",
    meaning: "There's a very small leak in the fuel vapor system.",
    parts: evapSmallLeak,
    severity: "low",
  },
  P0457: {
    title: "Evaporative emission leak (fuel cap loose or off)",
    meaning: "The gas cap is loose or missing.",
    parts: ["Gas cap"],
    severity: "low",
  },
  P0461: {
    title: "Fuel level sensor range/performance",
    meaning: "The fuel gauge reading doesn't change the way it should.",
    parts: ["Fuel level sending unit"],
    severity: "low",
  },
  P0480: {
    title: "Cooling fan 1 control circuit",
    meaning:
      "The computer can't run the radiator cooling fan, so the engine may overheat in traffic.",
    parts: ["Cooling fan relay", "Cooling fan motor", "Fan wiring"],
    severity: "medium",
  },
  P0491: {
    title: "Secondary air injection flow too low (bank 1)",
    meaning:
      "The pump that blows fresh air into the exhaust during a cold start isn't moving enough air.",
    parts: ["Secondary air pump", "Secondary air check valve", "Secondary air hoses"],
    severity: "low",
  },
  P0496: {
    title: "Evaporative emission purge flow too high",
    meaning:
      "Fuel vapor is being pulled into the engine when it shouldn't be, usually from a purge valve stuck open. It can cause rough idle or hard starts after refueling.",
    parts: ["EVAP purge valve", "EVAP hoses"],
    severity: "low",
  },
  P0500: {
    title: "Vehicle speed sensor",
    meaning: "The computer isn't getting a vehicle speed signal.",
    parts: ["Vehicle speed sensor", "Wheel speed (ABS) sensor", "Speed sensor wiring"],
    severity: "medium",
  },
  P0505: {
    title: "Idle air control system",
    meaning: "The idle speed isn't being controlled properly.",
    parts: ["Idle air control valve", "Dirty throttle body"],
    severity: "low",
  },
  P0506: {
    title: "Idle speed lower than expected",
    meaning: "The engine idles lower than the computer is asking for.",
    parts: ["Dirty throttle body", "Idle air control valve"],
    severity: "low",
  },
  P0507: {
    title: "Idle speed higher than expected",
    meaning: "The engine idles higher than the computer is asking for, often from a vacuum leak.",
    parts: ["Vacuum leak", "Dirty throttle body", "Idle air control valve"],
    severity: "low",
  },
  P0520: {
    title: "Engine oil pressure sensor/switch circuit",
    meaning:
      "The oil pressure sensor signal is invalid. Check the oil level to be sure it isn't real.",
    parts: ["Oil pressure sensor", "Sensor wiring"],
    severity: "medium",
  },
  P0521: {
    title: "Engine oil pressure sensor/switch range/performance",
    meaning: "The oil pressure reading doesn't make sense for how the engine is running.",
    parts: ["Engine oil (level and grade)", "Oil pressure sensor", "Oil pump"],
    severity: "high",
  },
  P0524: {
    title: "Engine oil pressure too low",
    meaning:
      "Oil pressure has dropped below a safe level. Low oil pressure can quickly damage the engine.",
    parts: ["Engine oil (low level)", "Oil pressure sensor", "Oil pump"],
    severity: "high",
  },
  P0530: {
    title: "A/C refrigerant pressure sensor circuit",
    meaning: "The air-conditioning pressure signal is invalid.",
    parts: ["A/C pressure sensor", "Low refrigerant"],
    severity: "low",
  },
  P0532: {
    title: "A/C refrigerant pressure sensor reads low",
    meaning:
      "The air-conditioning pressure signal is lower than expected, often because refrigerant is low.",
    parts: ["Low refrigerant", "A/C pressure sensor", "Sensor wiring"],
    severity: "low",
  },
  P0562: {
    title: "System voltage low",
    meaning: "The car's electrical system voltage is too low.",
    parts: ["Battery", "Alternator", "Corroded battery terminals"],
    severity: "medium",
  },
  P0563: {
    title: "System voltage high",
    meaning: "The car's electrical system voltage is too high.",
    parts: ["Alternator / voltage regulator"],
    severity: "medium",
  },
  P0571: {
    title: "Brake switch A circuit",
    meaning: "The brake pedal switch signal is invalid, which can also disable cruise control.",
    parts: ["Brake light switch"],
    severity: "low",
  },
  P0601: {
    title: "Engine computer memory checksum error",
    meaning: "The engine computer failed its own memory check.",
    parts: ["Engine control module (may only need reprogramming)"],
    severity: "medium",
  },
  P0603: {
    title: "Engine computer keep-alive memory error",
    meaning:
      "The engine computer lost its learned memory, often after the battery was disconnected.",
    parts: ["Battery or battery connection", "Engine control module"],
    severity: "low",
  },
  P0606: {
    title: "Engine computer processor fault",
    meaning: "The engine computer detected an internal fault.",
    parts: ["Engine control module"],
    severity: "high",
  },
  P0620: {
    title: "Generator control circuit",
    meaning: "The computer can't control the alternator.",
    parts: ["Alternator", "Alternator wiring"],
    severity: "medium",
  },
  P0627: {
    title: "Fuel pump control circuit open",
    meaning: "The fuel pump control circuit is open, which can leave the car unable to start.",
    parts: ["Fuel pump relay or driver module", "Fuel pump wiring"],
    severity: "high",
  },
  P0641: {
    title: "Sensor reference voltage A circuit",
    meaning: "The 5-volt supply shared by several sensors is shorted or open.",
    parts: ["A shorted sensor on that circuit", "Sensor wiring"],
    severity: "medium",
  },
  P0700: {
    title: "Transmission control system malfunction",
    meaning:
      "The transmission computer has stored its own fault code. A scan of the transmission module will show which one.",
    parts: ["Depends on the transmission module's code"],
    severity: "medium",
  },
  P0705: {
    title: "Transmission range sensor circuit",
    meaning: "The computer can't tell which gear (P R N D) is selected.",
    parts: ["Transmission range (neutral safety) switch"],
    severity: "medium",
  },
  P0715: {
    title: "Input/turbine speed sensor circuit",
    meaning: "The transmission input speed signal is missing.",
    parts: speedSensorParts,
    severity: "medium",
  },
  P0720: {
    title: "Output speed sensor circuit",
    meaning: "The transmission output speed signal is missing.",
    parts: speedSensorParts,
    severity: "medium",
  },
  P0730: {
    title: "Incorrect gear ratio",
    meaning: "The transmission is slipping or not in the gear the computer expected.",
    parts: ["Transmission fluid (low or burnt)", "Shift solenoids", "Internal transmission wear"],
    severity: "high",
  },
  P0740: {
    title: "Torque converter clutch circuit",
    meaning: "The computer can't control the torque converter lockup.",
    parts: ["Torque converter clutch solenoid", "Transmission wiring"],
    severity: "medium",
  },
  P0741: {
    title: "Torque converter clutch stuck off",
    meaning:
      "The torque converter isn't locking up, which hurts fuel economy and can overheat the transmission.",
    parts: ["Transmission fluid", "Torque converter clutch solenoid", "Torque converter"],
    severity: "medium",
  },
  P0750: {
    title: "Shift solenoid A",
    meaning: "Shift solenoid A isn't working, which can cause harsh or missed shifts.",
    parts: shiftSolenoidParts,
    severity: "medium",
  },
  P0755: {
    title: "Shift solenoid B",
    meaning: "Shift solenoid B isn't working, which can cause harsh or missed shifts.",
    parts: shiftSolenoidParts,
    severity: "medium",
  },
  P0760: {
    title: "Shift solenoid C",
    meaning: "Shift solenoid C isn't working, which can cause harsh or missed shifts.",
    parts: shiftSolenoidParts,
    severity: "medium",
  },
  P0765: {
    title: "Shift solenoid D",
    meaning: "Shift solenoid D isn't working, which can cause harsh or missed shifts.",
    parts: shiftSolenoidParts,
    severity: "medium",
  },
  P0868: {
    title: "Transmission fluid pressure low",
    meaning: "Transmission line pressure is too low.",
    parts: ["Transmission fluid (low level)", "Transmission pump or pressure control solenoid"],
    severity: "high",
  },
  P2096: {
    title: "Post-catalyst fuel trim too lean (bank 1)",
    meaning: "The sensor after the catalytic converter sees lean exhaust.",
    parts: ["Exhaust leak", "Downstream oxygen sensor", "Catalytic converter"],
    severity: "medium",
  },
  P2097: {
    title: "Post-catalyst fuel trim too rich (bank 1)",
    meaning: "The sensor after the catalytic converter sees rich exhaust.",
    parts: ["Downstream oxygen sensor", "Catalytic converter", "Upstream oxygen sensor"],
    severity: "medium",
  },
  P2101: {
    title: "Throttle actuator control motor circuit range/performance",
    meaning:
      "The electronic throttle isn't moving the way it was commanded. The car may limit power until it's fixed.",
    parts: ["Electronic throttle body", "Throttle body wiring"],
    severity: "high",
  },
  P2135: {
    title: "Throttle position sensor A/B voltage correlation",
    meaning:
      "The two throttle position signals disagree. The car may limit power until it's fixed.",
    parts: ["Electronic throttle body", "Throttle body wiring"],
    severity: "high",
  },
  P2138: {
    title: "Accelerator pedal position sensor D/E correlation",
    meaning:
      "The two accelerator pedal signals disagree. The car may limit power until it's fixed.",
    parts: ["Accelerator pedal assembly", "Pedal wiring"],
    severity: "high",
  },
  P2187: {
    title: "System too lean at idle (bank 1)",
    meaning: "The engine runs lean at idle, a classic sign of a vacuum leak.",
    parts: ["Vacuum leak", "PCV valve or hose", "Intake gasket"],
    severity: "medium",
  },
  P2188: {
    title: "System too rich at idle (bank 1)",
    meaning: "The engine runs rich at idle.",
    parts: ["Leaking fuel injector", "Fuel pressure regulator", "Purge valve stuck open"],
    severity: "medium",
  },
  P2195: {
    title: "Oxygen sensor signal stuck lean (bank 1, sensor 1)",
    meaning: "The upstream oxygen sensor always reads lean.",
    parts: ["Upstream oxygen sensor", "Vacuum or exhaust leak"],
    severity: "medium",
  },
  P2196: {
    title: "Oxygen sensor signal stuck rich (bank 1, sensor 1)",
    meaning: "The upstream oxygen sensor always reads rich.",
    parts: ["Upstream oxygen sensor", "Leaking fuel injector"],
    severity: "medium",
  },
  P2270: {
    title: "Oxygen sensor signal stuck lean (bank 1, sensor 2)",
    meaning: "The downstream oxygen sensor always reads lean.",
    parts: ["Downstream oxygen sensor", "Exhaust leak"],
    severity: "low",
  },
  P2271: {
    title: "Oxygen sensor signal stuck rich (bank 1, sensor 2)",
    meaning: "The downstream oxygen sensor always reads rich.",
    parts: ["Downstream oxygen sensor"],
    severity: "low",
  },
  P2002: {
    title: "Diesel particulate filter efficiency below threshold (bank 1)",
    meaning: "The particulate filter isn't trapping soot the way it should.",
    parts: ["Diesel particulate filter", "DPF pressure sensor"],
    severity: "medium",
  },
  P242F: {
    title: "Diesel particulate filter restriction: ash accumulation",
    meaning: "The particulate filter is filling with ash that regeneration can't burn off.",
    parts: ["Diesel particulate filter (clean or replace)"],
    severity: "medium",
  },
  P2463: {
    title: "Diesel particulate filter restriction: soot accumulation",
    meaning:
      "The particulate filter is clogged with soot. A long highway drive or a forced regeneration may clear it.",
    parts: ["Diesel particulate filter", "DPF pressure sensor"],
    severity: "medium",
  },
  P0A80: {
    title: "Replace hybrid battery pack",
    meaning: "The hybrid battery has cells that are out of balance or worn out.",
    parts: ["Hybrid battery pack or modules"],
    severity: "high",
  },
  U0001: {
    title: "High-speed CAN communication bus",
    meaning: "Modules on the main vehicle network can't talk to each other.",
    parts: lostCommParts,
    severity: "medium",
  },
  U0073: {
    title: "Control module communication bus A off",
    meaning: "The vehicle network has shut down, often from a shorted module or wire.",
    parts: lostCommParts,
    severity: "medium",
  },
  U0100: {
    title: "Lost communication with engine computer",
    meaning: "Other modules stopped hearing from the engine computer.",
    parts: ["Engine computer power or ground", "Network wiring", "Weak battery"],
    severity: "high",
  },
  U0101: {
    title: "Lost communication with transmission computer",
    meaning: "Other modules stopped hearing from the transmission computer.",
    parts: lostCommParts,
    severity: "medium",
  },
  U0121: {
    title: "Lost communication with ABS module",
    meaning:
      "Other modules stopped hearing from the anti-lock brake module, so ABS and traction control may be off.",
    parts: lostCommParts,
    severity: "high",
  },
  U0140: {
    title: "Lost communication with body control module",
    meaning: "Other modules stopped hearing from the body control module.",
    parts: lostCommParts,
    severity: "medium",
  },
  U0151: {
    title: "Lost communication with airbag module",
    meaning: "Other modules stopped hearing from the airbag module, so the airbags may not deploy.",
    parts: lostCommParts,
    severity: "high",
  },
  U0155: {
    title: "Lost communication with instrument cluster",
    meaning: "Other modules stopped hearing from the gauge cluster.",
    parts: lostCommParts,
    severity: "medium",
  },
  U0401: {
    title: "Invalid data received from engine computer",
    meaning: "Another module is receiving data from the engine computer that doesn't make sense.",
    parts: ["Engine computer (check its own codes first)"],
    severity: "medium",
  },
};
