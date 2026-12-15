/** The readings a weather station can be coloured by, in toolbar order. */
export type WeatherReading = "temperature" | "humidity" | "dewpoint" | "wind" | "precipitation";

export const WEATHER_READINGS: readonly WeatherReading[] = [
	"temperature",
	"humidity",
	"dewpoint",
	"wind",
	"precipitation"
];

/** The catalog dataset id the weather stations belong to. */
export const WEATHER_DATASET = "weather";

/** The entry type a reading is stored under (the wind reading is the wind speed). */
export function weatherEntryType(reading: WeatherReading): string {
	return reading === "wind" ? "windspeed" : reading;
}
