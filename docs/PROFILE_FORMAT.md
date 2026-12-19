# Format profile reference (schemaVersion 1)

A profile describes where records live inside one decoded **payload** of a save. Payload ids come from the importer:

- `file`: the file bytes (after XOR decoding, if XOR was found)
- `seg:N`: the Nth zlib, gzip or deflate stream found in the file
- `zip:<name>`: a ZIP entry

```json
{
  "schemaVersion": 1,
  "name": "FMM27 v1.0 players",
  "verified": false,
  "notes": "How the offsets were confirmed",
  "entities": {
    "players": {
      "payload": "seg:0",
      "locate": { "mode": "table", "start": 4096, "stride": 212, "count": 28000 },
      "attributeMax": 20,
      "filter": [{ "key": "name", "nonEmpty": true }],
      "fields": [
        { "key": "id", "type": "u32le", "at": 0 },
        { "key": "name", "type": "pstr8", "at": 4 },
        { "key": "ca", "type": "u8", "at": { "after": "name", "plus": 2 }, "editable": true, "min": 1, "max": 200 },
        { "key": "positions", "type": "u16le", "at": 60, "bits": { "0": "GK", "1": "DR", "2": "DC" } }
      ]
    }
  }
}
```

The offsets above only show the syntax. They are **not** FMM27 offsets.

## locate

| mode | keys | meaning |
|---|---|---|
| `table` | `start`, `stride`, `count` | fixed-size records |
| `sequential` | `start`, `count`, `trailing` | variable-size records, each starting where the previous one's last field ended, plus `trailing` bytes |
| `marker` | `markerHex`, `start?`, `end?`, `count?`, `recordOffset?` | every occurrence of a byte marker starts a record |

## fields

- `type`: `u8 i8 u16le u16be i16le i16be u32le u32be i32le i32be f32le f32be f64le u64le cstr pstr8 pstr16le pstr32le pstr16be pstr32be utf16pstr16le`
- `at`: a byte offset from the record start, or `{ "after": "<earlier key>", "plus": n }`
- `editable`: only allowed on fixed-width integer types, because writing those never shifts any other byte. `min` and `max` narrow the allowed range.
- `map`: labels for stored values. `bits`: bit index → label (the field reads as a list). Edits always write the raw stored value.

## Keys the analysis views understand

- **players:** `id name firstName lastName commonName age birthYear nationality clubId clubName positions ca pa value wage contractEnd morale condition foot`, plus `attr.<name>` (FM attribute names in camelCase, e.g. `attr.firstTouch`), `pers.<name>` (`professionalism ambition determination pressure temperament loyalty sportsmanship controversy adaptability consistency importantMatches injuryProneness versatility`) and `pos.<GK|DR|DC|DL|WBR|WBL|DM|MR|MC|ML|AMR|AMC|AML|ST>` (per-position ratings).
- **clubs:** `id name shortName nation division reputation balance transferBudget wageBudget stadium capacity`
- **staff:** `id name clubId clubName role age nationality ca pa attr.coaching …`
- **competitions:** `id name nation reputation level`

Other keys are extracted and shown in the raw field tables, but the analytics do not use them.
