"use client";

import { useId, useState } from "react";
import { countries } from "./geography";
import { worldCopy as copy } from "./copy";
import styles from "./world.module.css";

const aliases: Readonly<Record<string, string>> = {
  uk: "İngiltere Britanya United Kingdom Great Britain England",
  usa: "ABD Amerika United States United States of America",
  ussr: "SSCB Rusya Sovyet Soviet Union Russia",
  turkey: "Türkiye Cumhuriyeti Turkey Turkiye",
  china: "Milliyetçi Çin Republic of China",
  czechoslovakia: "Çekya Slovakya Czech Slovakia",
  yugoslavia: "Sırbistan Hırvatistan Serbia Croatia",
  siam: "Tayland Thailand",
  manchukuo: "Mançurya Manchuria",
  xinjiang: "Sincan Uyghur",
  tannutuva: "Tannu Tuva",
  saudi: "Saudi Arabia",
  oman: "Muscat Oman",
  trucial: "BAE Birleşik Arap Emirlikleri United Arab Emirates UAE",
  transjordan: "Ürdün Jordan",
  india: "Hindistan British India",
  malaya: "Malezya Malaysia British Malaya",
  indochina: "Vietnam Laos Kamboçya Cambodia French Indochina",
  eastindies: "Endonezya Indonesia Dutch East Indies",
  southafrica: "South Africa",
  newzealand: "New Zealand",
  elsalvador: "El Salvador",
  costarica: "Costa Rica",
  sanmarino: "San Marino",
  vatican: "Vatican City",
  dominican: "Dominican Republic",
};

/** Match Turkish names with or without accents, as well as common country aliases. */
export function normalizeCountrySearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
}

const searchableCountries = [...countries].sort((a, b) => a.name.localeCompare(b.name, "tr-TR"))
  .map(country => ({ country, search: normalizeCountrySearch(`${country.name} ${country.id} ${aliases[country.id] ?? ""}`) }));

export function findCountries(query: string) {
  const tokens = normalizeCountrySearch(query).split(" ").filter(Boolean);
  return searchableCountries.filter(item => tokens.every(token => item.search.includes(token))).map(item => item.country);
}

/** Shared by solo setup and the online lobby; unavailable countries remain visible. */
export function CountryPicker({ value, onChange, disabled = false, unavailable, unavailableLabel = copy.countryUnavailable }: {
  value: string;
  onChange: (country: string) => void;
  disabled?: boolean;
  unavailable?: ReadonlySet<string>;
  unavailableLabel?: string;
}) {
  const [query, setQuery] = useState("");
  const id = useId(), filtered = findCountries(query);
  const available = filtered.filter(country => !unavailable?.has(country.id));
  return <div className={styles.countryPicker}>
    <label htmlFor={`${id}-search`}>{copy.search}</label>
    <div className={styles.countrySearch}>
      <input id={`${id}-search`} type="search" value={query} disabled={disabled} autoComplete="off"
        placeholder={copy.searchPlaceholder} aria-describedby={`${id}-hint`}
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && available.length === 1) {
            event.preventDefault(); onChange(available[0].id);
          }
        }} />
      {query && <button type="button" disabled={disabled} onClick={() => setQuery("")}>{copy.clearSearch}</button>}
    </div>
    <p id={`${id}-hint`} className={styles.pickerHint}>{copy.pickHint}</p>
    <p className={styles.countryCount} role="status">{filtered.length} / {countries.length} {copy.countryCount}</p>
    <div className={styles.countryGrid} role="group" aria-label={copy.countryList}>
      {filtered.map(country => {
        const selected = country.id === value, unavailableCountry = unavailable?.has(country.id);
        return <button type="button" key={country.id} aria-pressed={selected}
          disabled={disabled || unavailableCountry} onClick={() => onChange(country.id)}>
          <span className={styles.choiceFlag} aria-hidden="true">{country.flag}</span>
          <span className={styles.choiceName}>{country.name}
            {(unavailableCountry || selected) && <small>{unavailableCountry ? unavailableLabel : copy.countrySelected}</small>}
          </span>
        </button>;
      })}
      {!filtered.length && <p className={styles.noCountries}>{copy.noCountries}</p>}
    </div>
  </div>;
}
