"""Generate local map paths directly from Natural Earth Admin 1 v5.1.1 (public domain).
Download https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_1_states_provinces.zip
Run: python3 tools/generate-mexico-map.py /path/to/archive.zip
No dependencies; verifies pinned archive before reading its DBF and Polygon records.
"""
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from zipfile import ZipFile

SOURCE = "https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_1_states_provinces.zip"
SHA = "efc59726337323058f9446210adc96673179cd344e053666ee3d28cb58ba2b05"
BASE = "ne_10m_admin_1_states_provinces"
VERSION = "5.1.1"
CENTRAL = {"Ciudad de México", "Estado de México", "Morelos", "Tlaxcala", "Hidalgo", "Puebla", "Querétaro"}


def generate(archive):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        raise ValueError("Unexpected Natural Earth archive hash")
    with ZipFile(archive) as z:
        if z.read(BASE + ".VERSION.txt").decode().strip() != VERSION:
            raise ValueError("Unexpected Natural Earth version")
        dbf, shp = z.read(BASE + ".dbf"), z.read(BASE + ".shp")
    count, header, row_size = struct.unpack_from("<IHH", dbf, 4)
    fields, offset = {}, 1
    for i in range(32, header - 1, 32):
        d = dbf[i:i+32]
        name = d[:11].split(b"\0")[0].decode()
        fields[name] = (offset, d[16])
        offset += d[16]
    if offset != row_size:
        raise ValueError("Unexpected DBF row layout")
    def field(row, name):
        start, size = fields[name]
        return row[start:start+size].decode("utf-8").strip("\0 ")
    # Equirectangular local map, standard latitude 23.5°N. Quantize ~1 km.
    # Shared input vertices snap identically; no per-state line simplification.
    def project(lon, lat):
        return round((lon+118)*100*math.cos(math.radians(23.5))), round((34-lat)*100)
    entries, coords, central_coords = [], [], []
    collapsed = 0
    offset = 100
    for index in range(count):
        record_num, words = struct.unpack_from(">II", shp, offset)
        if record_num != index + 1:
            raise ValueError("SHP/DBF record mismatch")
        record = memoryview(shp)[offset+8:offset+8+2*words]
        offset += 8 + 2*words
        row = dbf[header + index*row_size:header + (index+1)*row_size]
        if field(row, "adm0_a3") != "MEX":
            continue
        if struct.unpack_from("<I", record)[0] != 5:
            raise ValueError("Unexpected shape type")
        name = field(row, "name") or None
        name = {"México":"Estado de México", "Distrito Federal":"Ciudad de México"}.get(name, name)
        code = field(row, "adm1_code")
        parts, points = struct.unpack_from("<II", record, 36)
        starts = list(struct.unpack_from("<" + "I"*parts, record, 44)) + [points]
        rings = []
        for start, end in zip(starts, starts[1:]):
            ring = []
            for i in range(start, end):
                p = project(*struct.unpack_from("<dd", record, 44+4*parts+16*i))
                if not ring or ring[-1] != p:
                    ring.append(p)
            if ring and ring[0] == ring[-1]:
                ring.pop()
            if len(set(ring)) < 3:
                collapsed += 1
                continue
            rings.append("M"+"L".join(f"{x},{y}" for x,y in ring)+"Z")
            coords.extend(ring)
            if name in CENTRAL:
                central_coords.extend(ring)
        if not rings:
            raise ValueError(f"Empty feature {code}")
        entries.append({"id":code,"name":name,"path":" ".join(rings)})
    if offset != len(shp) or len(entries) != 33 or len({e["id"] for e in entries}) != 33 or len({e["name"] for e in entries if e["name"]}) != 32:
        raise ValueError("Mexico feature/record mismatch")
    def box(points, pad):
        xs,ys=zip(*points)
        return [min(xs)-pad,min(ys)-pad,max(xs)-min(xs)+2*pad,max(ys)-min(ys)+2*pad]
    result = (
        "// Generated directly from Natural Earth 1:10m Admin 1 v5.1.1, public domain.\n"
        f"// Source: {SOURCE}\n"
        f"// Archive SHA-256: {SHA}\n"
        "// Terms: https://www.naturalearthdata.com/about/terms-of-use/\n"
        "// Regenerate with tools/generate-mexico-map.py. Projected and quantized ~1 km; generalized boundaries.\n"
        f"// {collapsed} sub-resolution rings collapsed during quantization. No named entity omitted.\n"
        "export const MAP_VIEWBOX = "+json.dumps(box(coords,35))+";\n"
        "export const CENTRAL_VIEWBOX = "+json.dumps(box(central_coords,12))+";\n"
        "export const MEXICO_MAP = "+json.dumps(entries,ensure_ascii=False,separators=(",",":"))+";\n"
    )
    return result

if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "app" / "mexico-map-data.mjs"
    target.write_text(generate(Path(sys.argv[1])), encoding="utf-8")
    print(target, target.stat().st_size)
