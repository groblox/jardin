import { useCallback, useEffect, useMemo, useState } from 'react';
import type { WeatherBundle } from '../../core/model/types.ts';
import { isoDate, parseIso } from '../../core/shared/util.ts';
import type { SeasonWeather } from '../../core/weather/weather.ts';
import { api } from '../api.ts';

export function useWeather(ready: boolean, server: boolean, lat: number, lon: number) {
  const [weather, setWeather] = useState<WeatherBundle | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [seasonWeather, setSeasonWeather] = useState<SeasonWeather | null>(null);

  const refreshWeather = useCallback(() => {
    setWeatherError(null);
    api.weather(server, lat, lon).then(setWeather, (e) => setWeatherError(e.message));
  }, [server, lat, lon]);
  useEffect(() => {
    if (ready) refreshWeather();
  }, [ready, refreshWeather]);

  // The year to date, for the pest models that count warmth; once per forecast.
  useEffect(() => {
    if (weather) api.seasonWeather(server, lat, lon, weather).then(setSeasonWeather, () => setSeasonWeather(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weather?.fetchedAt, server]);

  const todayIso = weather?.today ?? isoDate(new Date());
  return useMemo(
    () => ({
      weather, weatherError, refreshWeather, seasonWeather,
      /**
       * The garden's date, in the site's own time zone once the forecast has loaded (this computer's until
       * then). Every page uses it, so they agree on what day it is.
       */
      todayIso,
      /** The same as a Date (local noon). */
      todayDate: parseIso(todayIso),
    }),
    [weather, weatherError, refreshWeather, seasonWeather, todayIso],
  );
}
