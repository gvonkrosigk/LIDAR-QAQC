import { Injectable } from '@angular/core';
import { CheckpointRow } from './models';

export interface ParsedCheckpointImport {
  rows: CheckpointRow[];
  errors: string[];
  warnings: string[];
  headers: string[];
  format: 'csv' | 'xml' | 'landxml' | 'ttm' | 'unknown';
  meta: {
    hasVP: boolean;
    hasHP: boolean;
    count: number;
    [key: string]: unknown;
  };
}

@Injectable({ providedIn: 'root' })
export class CheckpointParserService {
  private readonly numRe = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  private readonly pointNames = ['point', 'pointid', 'pointnumber', 'pointno', 'pointnum', 'pointname', 'pointlabel', 'pt', 'ptid', 'ptnumber', 'ptno', 'ptnum', 'ptname', 'name', 'label', 'number', 'id'];

  async readFile(file: File): Promise<ParsedCheckpointImport> {
    const text = await file.text();
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (['.xml', '.landxml'].includes(ext)) return this.parseXml(text);
    if (ext === '.ttm') return this.parseTtm(text);
    return this.parseCsv(text);
  }

  parseText(text: string, hint = 'csv'): ParsedCheckpointImport {
    const ext = String(hint || '').toLowerCase().replace('.', '');
    if (ext === 'xml' || ext === 'landxml') return this.parseXml(text);
    if (ext === 'ttm') return this.parseTtm(text);
    return this.parseCsv(text);
  }

  private makeRow(overrides: Partial<CheckpointRow> = {}): CheckpointRow {
    return {
      point: '',
      point_raw: '',
      northing: 0,
      easting: 0,
      elevation: 0,
      code: '',
      verticalPrecision: 0,
      horizontalPrecision: 0,
      attrs: {},
      surfaceElev: null,
      samplingStatus: null,
      ...overrides,
    };
  }

  private normalizeHeader(value: string): string {
    return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  private detectDelimiter(headerLine: string): string {
    const candidates = [',', '\t', ';', '|'];
    let best = ',';
    let bestCount = -1;
    for (const candidate of candidates) {
      const count = headerLine.split(candidate).length - 1;
      if (count > bestCount) {
        best = candidate;
        bestCount = count;
      }
    }
    return best;
  }

  private splitDelimitedLine(line: string, delimiter: string): string[] {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
          continue;
        }
        inQuotes = !inQuotes;
        continue;
      }
      if (ch === delimiter && !inQuotes) {
        out.push(current);
        current = '';
        continue;
      }
      current += ch;
    }
    out.push(current);
    return out;
  }

  private parseCsv(text: string): ParsedCheckpointImport {
    const trimmed = String(text || '').trim();
    if (!trimmed) {
      return { rows: [], errors: ['File is empty'], warnings: [], headers: [], format: 'csv', meta: { hasHP: false, hasVP: false, count: 0 } };
    }

    const lines = trimmed.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((line) => line.trim().length > 0);
    if (lines.length < 2) {
      return { rows: [], errors: ['File must have at least a header row and one data row.'], warnings: [], headers: [], format: 'csv', meta: { hasHP: false, hasVP: false, count: 0 } };
    }

    const delimiter = this.detectDelimiter(lines[0]);
    const headers = this.splitDelimitedLine(lines[0], delimiter).map((h) => String(h).trim());
    const headerIndex = {
      point: this.findHeader(headers, this.pointNames),
      north: this.findHeader(headers, ['northing', 'north', 'n', 'y']),
      east: this.findHeader(headers, ['easting', 'east', 'e', 'x']),
      elev: this.findHeader(headers, ['elevation', 'elev', 'z', 'height', 'alt', 'altitude']),
      code: this.findHeader(headers, ['code', 'feature', 'desc', 'description', 'type']),
      vp: this.findHeader(headers, ['verticalprecision', 'verticalprec', 'vertprec', 'vprec', 'vp', 'sigmav']),
      hp: this.findHeader(headers, ['horizontalprecision', 'horizontalprec', 'hprec', 'hp']),
    };

    if (headerIndex.north < 0 || headerIndex.east < 0 || headerIndex.elev < 0) {
      const missing = [];
      if (headerIndex.north < 0) missing.push('Northing');
      if (headerIndex.east < 0) missing.push('Easting');
      if (headerIndex.elev < 0) missing.push('Elevation');
      return { rows: [], errors: [`Missing required columns: ${missing.join(', ')}. Found: ${headers.join(', ')}`], warnings: [], headers, format: 'csv', meta: { hasHP: false, hasVP: false, count: 0 } };
    }

    const attrCols = headers.map((header, index) => ({ header, index })).filter((item) => /^attr\d+$/i.test(this.normalizeHeader(item.header)));
    const rows: CheckpointRow[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];

    const get = (row: string[], index: number): string => (index >= 0 && index < row.length) ? String(row[index] ?? '').trim() : '';
    const getNum = (row: string[], index: number): number | null => {
      const value = Number.parseFloat(get(row, index));
      return Number.isFinite(value) ? value : null;
    };

    for (let i = 1; i < lines.length; i++) {
      const row = this.splitDelimitedLine(lines[i], delimiter);
      const n = getNum(row, headerIndex.north);
      const e = getNum(row, headerIndex.east);
      const z = getNum(row, headerIndex.elev);
      if (n === null || e === null || z === null) {
        errors.push(`Row ${i + 1}: invalid coordinates (N=${get(row, headerIndex.north)}, E=${get(row, headerIndex.east)}, Z=${get(row, headerIndex.elev)})`);
        continue;
      }
      const point = this.cleanPoint(get(row, headerIndex.point)) || `PT${i}`;
      const attrs: Record<string, string> = {};
      attrCols.forEach(({ header, index }) => (attrs[header] = get(row, index)));
      rows.push(this.makeRow({
        point,
        point_raw: point,
        northing: n,
        easting: e,
        elevation: z,
        code: get(row, headerIndex.code),
        verticalPrecision: Math.max(0, getNum(row, headerIndex.vp) || 0),
        horizontalPrecision: Math.max(0, getNum(row, headerIndex.hp) || 0),
        attrs,
      }));
    }

    return {
      rows,
      errors,
      warnings,
      headers,
      format: 'csv',
      meta: {
        hasVP: rows.some((row) => (row.verticalPrecision || 0) > 0),
        hasHP: rows.some((row) => (row.horizontalPrecision || 0) > 0),
        count: rows.length,
      },
    };
  }

  private parseXml(text: string): ParsedCheckpointImport {
    const errors: string[] = [];
    const warnings: string[] = [];
    const rows: CheckpointRow[] = [];
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    const parserError = doc.querySelector('parsererror');
    if (parserError) {
      return this.parseLoosePointXml(text);
    }

    const rootTag = this.normalizeHeader(doc.documentElement?.tagName || '');
    if (rootTag === 'landxml' || text.toLowerCase().includes('landxml')) {
      return this.parseLandXml(doc, errors, warnings);
    }

    const points = Array.from(doc.querySelectorAll('CgPoint, cgPoint, Point, point, CheckPoint, Checkpoint, SurveyPoint, DataPoint, Row, Record'));
    if (points.length === 0) {
      const allEls = Array.from(doc.getElementsByTagName('*'));
      allEls.forEach((el, index) => {
        const n = this.pickScalar(el, ['northing', 'north', 'n', 'latitude', 'lat', 'y']);
        const e = this.pickScalar(el, ['easting', 'east', 'e', 'longitude', 'lon', 'long', 'x']);
        const z = this.pickScalar(el, ['elevation', 'elev', 'z', 'height', 'alt', 'altitude', 'ht']);
        if (n === null || e === null || z === null) return;
        const point = this.cleanPoint(this.pickText(el, this.pointNames)) || `PT${index + 1}`;
        rows.push(this.makeRow({ point, point_raw: point, northing: n, easting: e, elevation: z }));
      });
    } else {
      points.forEach((el, index) => {
        const point = this.cleanPoint(this.pickText(el, this.pointNames) || this.pickAttr(el, this.pointNames) || `PT${index + 1}`);
        const n = this.pickScalar(el, ['northing', 'north', 'n', 'latitude', 'lat', 'y']);
        const e = this.pickScalar(el, ['easting', 'east', 'e', 'longitude', 'lon', 'long', 'x']);
        const z = this.pickScalar(el, ['elevation', 'elev', 'z', 'height', 'alt', 'altitude', 'ht']);
        if (n === null || e === null || z === null) return;
        rows.push(this.makeRow({ point, point_raw: point, northing: n, easting: e, elevation: z, code: this.cleanPoint(this.pickText(el, ['code', 'desc', 'description', 'feature', 'type'])) }));
      });
    }

    if (!rows.length) {
      errors.push('No recognisable point elements found. Supported: XML with Northing/Easting/Elevation values.');
    }

    if (rows.length > 0 && rows.length < 20) {
      warnings.push(`Only ${rows.length} points found. ASPRS recommends >=20 per land cover class.`);
    }

    return {
      rows,
      errors,
      warnings,
      headers: ['point', 'northing', 'easting', 'elevation', 'code', 'verticalPrecision'],
      format: 'xml',
      meta: {
        hasVP: rows.some((row) => (row.verticalPrecision || 0) > 0),
        hasHP: rows.some((row) => (row.horizontalPrecision || 0) > 0),
        count: rows.length,
      },
    };
  }

  private parseLoosePointXml(text: string): ParsedCheckpointImport {
    const pointTags = String(text || '').match(/<\s*Point\b[^>]*\/?>/gi) || [];
    const rows: CheckpointRow[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];
    pointTags.forEach((tag, index) => {
      const e = this.parseNumber(this.pickAttrText(tag, ['easting', 'east', 'e', 'x', 'longitude', 'lon', 'long']));
      const n = this.parseNumber(this.pickAttrText(tag, ['northing', 'north', 'n', 'y', 'latitude', 'lat']));
      const z = this.parseNumber(this.pickAttrText(tag, ['elevation', 'elev', 'z', 'height', 'alt', 'altitude', 'ht']));
      if (e === null || n === null || z === null) return;
      const point = this.cleanPoint(this.pickAttrText(tag, this.pointNames)) || `PT${index + 1}`;
      rows.push(this.makeRow({ point, point_raw: point, northing: n, easting: e, elevation: z }));
    });
    if (!rows.length) errors.push('Malformed XML detected and no valid <Point ...> coordinates could be recovered.');
    return {
      rows,
      errors,
      warnings,
      headers: ['point', 'northing', 'easting', 'elevation', 'code', 'verticalPrecision'],
      format: 'xml',
      meta: {
        hasVP: rows.some((row) => (row.verticalPrecision || 0) > 0),
        hasHP: rows.some((row) => (row.horizontalPrecision || 0) > 0),
        count: rows.length,
      },
    };
  }

  private parseLandXml(doc: Document, errors: string[], warnings: string[]): ParsedCheckpointImport {
    const rows: CheckpointRow[] = [];
    let seq = 1;
    const unitMeta = this.extractLandXmlUnitMeta(doc);
    const allElements = Array.from(doc.getElementsByTagName('*'));
    const byLocalName = (name: string): Element[] => allElements.filter((el) =>
      this.normalizeHeader(el.localName || el.tagName) === this.normalizeHeader(name) ||
      this.normalizeHeader(el.tagName) === this.normalizeHeader(name)
    );

    const cgPoints = [...byLocalName('CgPoint'), ...byLocalName('cgPoint')]
      .filter((el, index, arr) => arr.indexOf(el) === index);
    cgPoints.forEach((el) => {
      const name = this.pickAttr(el, ['name', 'id', 'pntRef', 'oID']) || `CP${seq}`;
      let n = this.parseNumber(this.pickText(el, ['Northing', 'northing', 'N']) || '');
      let e = this.parseNumber(this.pickText(el, ['Easting', 'easting', 'E']) || '');
      let z = this.parseNumber(this.pickText(el, ['Elevation', 'elevation', 'Elev', 'Height', 'Z']) || '');
      if (n === null || e === null || z === null) {
        const parts = this.parseNumberList(el.textContent || '');
        if (parts.length >= 3) {
          [n, e, z] = [parts[0], parts[1], parts[2]];
        }
      }
      if (n === null || e === null || z === null) {
        errors.push(`CgPoint "${name}": could not extract N/E/Z`);
        return;
      }
      const code = this.pickAttr(el, ['code', 'desc', 'feature', 'ptNote']) || this.pickText(el, ['Code', 'Feature', 'Desc']) || '';
      const vp = Math.max(0, this.parseNumber(this.pickAttr(el, ['vertPrec', 'sv', 'vPrec']) || this.pickText(el, ['VertPrec']) || '') || 0);
      rows.push(this.makeRow({ point: name, point_raw: name, northing: n, easting: e, elevation: z, code, verticalPrecision: vp }));
      seq += 1;
    });

    if (rows.length === 0) {
      const surveyPoints = allElements.filter((el) => {
        const local = this.normalizeHeader(el.localName || el.tagName);
        const parent = this.normalizeHeader(el.parentElement?.localName || el.parentElement?.tagName || '');
        return local === 'point' && ['pointgroup', 'pointgroups', 'survey'].includes(parent);
      });
      surveyPoints.forEach((el) => {
        const name = this.pickAttr(el, ['name', 'id']) || this.pickText(el, ['Name', 'ID']) || `PT${seq}`;
        let n = this.parseNumber(this.pickText(el, ['Northing', 'northing']) || this.pickAttr(el, ['northing', 'n']) || '');
        let e = this.parseNumber(this.pickText(el, ['Easting', 'easting']) || this.pickAttr(el, ['easting', 'e']) || '');
        let z = this.parseNumber(this.pickText(el, ['Elevation', 'elevation', 'Elev']) || this.pickAttr(el, ['elevation', 'z', 'elev']) || '');
        if (n === null || e === null || z === null) {
          const parts = this.parseNumberList(el.textContent || '');
          if (parts.length >= 3) {
            [n, e, z] = [parts[0], parts[1], parts[2]];
          }
        }
        if (n === null || e === null || z === null) return;
        const code = this.pickAttr(el, ['code', 'desc']) || '';
        rows.push(this.makeRow({ point: name, point_raw: name, northing: n, easting: e, elevation: z, code }));
        seq += 1;
      });
    }

    if (!rows.length) {
      errors.push('LandXML detected but no points extracted. Tried <CgPoint> and <Survey>/<PointGroups>/<Point>.');
    }
    if (rows.length > 0 && rows.length < 20) {
      warnings.push(`Only ${rows.length} points found. ASPRS recommends >=20 per land cover class.`);
    }

    return {
      rows,
      errors,
      warnings,
      headers: ['point', 'northing', 'easting', 'elevation', 'code', 'verticalPrecision'],
      format: 'landxml',
      meta: {
        ...unitMeta,
        hasVP: rows.some((row) => (row.verticalPrecision || 0) > 0),
        hasHP: rows.some((row) => (row.horizontalPrecision || 0) > 0),
        count: rows.length,
      },
    };
  }

  private parseTtm(text: string): ParsedCheckpointImport {
    const rows: CheckpointRow[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];
    const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    lines.forEach((raw, index) => {
      const line = String(raw || '').trim();
      if (!line || /^(#|\/\/|;|!)/.test(line)) return;
      const values = line.match(this.numRe) || [];
      if (values.length < 3) return;
      const triples = values.slice(-3).map((value) => Number(value));
      if (!triples.every(Number.isFinite)) return;
      const [n, e, z] = triples;
      const firstToken = this.cleanPoint(line.split(/\s+/)[0] || '');
      const point = values.length > 3 ? firstToken : '';
      const pointLabel = point || `PT${rows.length + 1}`;
      rows.push(this.makeRow({ point: pointLabel, point_raw: pointLabel, northing: n, easting: e, elevation: z }));
      if (Math.abs(n) > 20000000 || Math.abs(e) > 20000000) {
        warnings.push(`Line ${index + 1}: coordinate magnitude looks unusual (N=${n}, E=${e}).`);
      }
    });
    if (!rows.length) errors.push('No valid TTM coordinate triples were found.');
    return {
      rows,
      errors,
      warnings,
      headers: ['point', 'northing', 'easting', 'elevation', 'code', 'verticalPrecision'],
      format: 'ttm',
      meta: {
        hasVP: rows.some((row) => (row.verticalPrecision || 0) > 0),
        hasHP: rows.some((row) => (row.horizontalPrecision || 0) > 0),
        count: rows.length,
      },
    };
  }

  private cleanPoint(value: unknown): string {
    return String(value ?? '').trim();
  }

  private parseNumber(value: string): number | null {
    const num = Number.parseFloat(value);
    return Number.isFinite(num) ? num : null;
  }

  private parseNumberList(value: string): number[] {
    return (String(value || '').match(this.numRe) || [])
      .map((token) => Number(token))
      .filter((num) => Number.isFinite(num));
  }

  private extractLandXmlUnitMeta(doc: Document): Record<string, unknown> {
    const meta: Record<string, unknown> = {};
    Array.from(doc.getElementsByTagName('*')).forEach((el) => {
      const tag = this.normalizeHeader(el.localName || el.tagName);
      if (!['units', 'metric', 'imperial'].includes(tag)) return;
      Array.from(el.attributes).forEach((attr) => {
        const key = this.normalizeHeader(attr.name);
        if (key === 'linearunit' && !meta['linearUnit']) meta['linearUnit'] = String(attr.value || '').trim();
        if (key === 'widthunit' && !meta['widthUnit']) meta['widthUnit'] = String(attr.value || '').trim();
        if (key === 'heightunit' && !meta['heightUnit']) meta['heightUnit'] = String(attr.value || '').trim();
        if (key === 'elevationunit' && !meta['elevationUnit']) meta['elevationUnit'] = String(attr.value || '').trim();
      });
    });
    if (!meta['heightUnit'] && meta['linearUnit']) meta['heightUnit'] = meta['linearUnit'];
    if (!meta['elevationUnit'] && meta['linearUnit']) meta['elevationUnit'] = meta['linearUnit'];
    return meta;
  }

  private findHeader(headers: string[], names: string[]): number {
    for (const name of names) {
      const idx = headers.findIndex((header) => this.normalizeHeader(header) === this.normalizeHeader(name));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  private pickScalar(el: Element, names: string[]): number | null {
    for (const name of names) {
      const attr = this.pickAttr(el, [name]);
      if (attr !== null) {
        const num = this.parseNumber(attr);
        if (num !== null) return num;
      }
      const child = this.pickText(el, [name]);
      if (child !== null) {
        const num = this.parseNumber(child);
        if (num !== null) return num;
      }
    }
    return null;
  }

  private pickText(el: Element, names: string[]): string | null {
    for (const name of names) {
      const child = Array.from(el.children).find((candidate) => this.normalizeHeader(candidate.tagName) === this.normalizeHeader(name));
      if (child?.textContent?.trim()) return child.textContent.trim();
    }
    return null;
  }

  private pickAttr(el: Element, names: string[]): string | null {
    for (const name of names) {
      const attr = Array.from(el.attributes).find((candidate) => this.normalizeHeader(candidate.name) === this.normalizeHeader(name));
      if (attr) return attr.value.trim();
    }
    return null;
  }

  private pickAttrText(tag: string, names: string[]): string {
    for (const name of names) {
      const re = new RegExp(`\\b${name}\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')`, 'i');
      const match = tag.match(re);
      if (match) return String(match[1] ?? match[2] ?? '').trim();
    }
    return '';
  }
}
