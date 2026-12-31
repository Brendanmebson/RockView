// Excel / PDF exports, generated in the browser (the old Express backend did this with exceljs + pdfkit).
import { ApiError, Handler, Row, getMe } from './core';
import { REPORT_SELECT } from './mappers';
import { buildReportQuery } from './reports';
import { supabase } from '../../lib/supabase';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const titleCase = (v: string | null | undefined, fallback: string) =>
  (v || fallback).replace(/_/g, ' ').toUpperCase();

const centreChain = (r: Row) => {
  const centre = r.centre ?? {};
  const area = centre.area ?? {};
  const district = area.district ?? {};
  return { centre, area, district };
};

const writeXlsx = async (workbook: { xlsx: { writeBuffer: () => Promise<ArrayBuffer> } }) =>
  new Blob([await workbook.xlsx.writeBuffer()], { type: XLSX_MIME });

export const exportReportsExcel: Handler = async ({ query }) => {
  await getMe();
  // Default to fully approved reports, but honour an explicit status filter from the export dialog.
  const filters = { ...query, status: query.status || 'district_approved' };
  const { query: q } = await buildReportQuery(filters);
  const { data, error } = await q.limit(5000);
  if (error) throw new ApiError(400, error.message);
  const reports = data as Row[];
  if (!reports.length) throw new ApiError(404, 'No approved reports found for export.');

  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'RockView Church System';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Weekly Reports');

  sheet.mergeCells('A1:T1');
  const title = sheet.getCell('A1');
  title.value = 'HOUSE ON THE ROCK CHURCH - WEEKLY REPORTS';
  title.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B5E20' } };
  title.alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.mergeCells('A2:T2');
  const exported = sheet.getCell('A2');
  exported.value = `Exported on: ${new Date().toLocaleDateString()}`;
  exported.font = { name: 'Calibri', size: 12, italic: true };
  exported.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.addRow([]);

  const headerRow = sheet.addRow([
    'District', 'Area Supervisor', 'CITH Centre', 'Location', 'Week', 'Event Type', 'Event Description',
    'Male', 'Female', 'Children', 'Total Attendance', 'Offerings (₦)', 'Testimonies', 'First Timers',
    'Followed Up', 'Converted', 'Mode of Meeting', 'Remarks', 'Submitted By', 'Status',
  ]);
  headerRow.height = 25;
  const thin = (argb: string) => ({ style: 'thin' as const, color: { argb } });
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF366092' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { top: thin('FF000000'), left: thin('FF000000'), bottom: thin('FF000000'), right: thin('FF000000') };
  });

  reports.forEach((r, index) => {
    const { centre, area, district } = centreChain(r);
    const male = r.male || 0;
    const female = r.female || 0;
    const children = r.children || 0;
    const row = sheet.addRow([
      district.name || 'Unknown District',
      area.name || 'Unknown Area',
      centre.name || 'Unknown Centre',
      centre.location || 'Unknown Location',
      r.week ? new Date(r.week).toLocaleDateString() : '',
      titleCase(r.event_type, 'regular_service'),
      r.event_description || '',
      male, female, children, male + female + children,
      Number(r.offerings) || 0,
      r.number_of_testimonies || 0,
      r.number_of_first_timers || 0,
      r.first_timers_followed_up || 0,
      r.first_timers_converted_to_cith || 0,
      (r.mode_of_meeting || 'physical').toUpperCase(),
      r.remarks || '',
      r.submitter?.name || 'Unknown User',
      titleCase(r.status, 'unknown'),
    ]);
    row.height = 20;
    row.eachCell((cell, col) => {
      cell.font = { name: 'Calibri', size: 10 };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: col >= 8 && col <= 16 ? 'center' : 'left' };
      if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
      cell.border = { top: thin('FFD0D0D0'), left: thin('FFD0D0D0'), bottom: thin('FFD0D0D0'), right: thin('FFD0D0D0') };
    });
    [8, 9, 10, 11, 13, 14, 15, 16].forEach((c) => (row.getCell(c).numFmt = '0'));
    row.getCell(12).numFmt = '#,##0.00';
  });

  sheet.columns.forEach((column) => {
    let max = 0;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      max = Math.max(max, cell.value ? cell.value.toString().length : 10);
    });
    column.width = Math.min(Math.max(max + 2, 10), 40);
  });

  return writeXlsx(workbook);
};

type Line = [label: string, value: string | number] | string;

const singleReportLines = (r: Row): Line[] => {
  const { centre, area, district } = centreChain(r);
  const total = (r.male || 0) + (r.female || 0) + (r.children || 0);
  const lines: Line[] = [
    ['District', district.name || 'Unknown District'],
    ['Area', area.name || 'Unknown Area'],
    ['CITH Centre', centre.name || 'Unknown Centre'],
    ['Location', centre.location || 'Unknown Location'],
    ['Week', r.week ? new Date(r.week).toDateString() : 'Unknown Date'],
    ['Event Type', r.event_type || 'regular_service'],
  ];
  if (r.event_description) lines.push(['Event Description', r.event_description]);
  lines.push(
    '', 'ATTENDANCE DATA',
    ['Male', r.male || 0], ['Female', r.female || 0], ['Children', r.children || 0], ['Total', total],
    '', 'OTHER INFORMATION',
    ['Offerings', `NGN ${Number(r.offerings || 0).toLocaleString()}`],
    ['Testimonies', r.number_of_testimonies || 0],
    ['First Timers', r.number_of_first_timers || 0],
    ['First Timers Followed Up', r.first_timers_followed_up || 0],
    ['First Timers Converted', r.first_timers_converted_to_cith || 0],
    ['Mode of Meeting', r.mode_of_meeting || 'physical'],
  );
  if (r.remarks) lines.push('', 'REMARKS', r.remarks);
  lines.push('', 'APPROVAL INFORMATION', ['Status', r.status], ['Submitted by', r.submitter?.name || 'Unknown']);
  if (r.area_approver) lines.push(['Area Approved by', r.area_approver.name]);
  if (r.zonal_approver) lines.push(['Zonal Approved by', r.zonal_approver.name]);
  if (r.district_approver) lines.push(['District Approved by', r.district_approver.name]);
  return lines;
};

export const exportSingleReport: Handler = async ({ params, query }) => {
  await getMe();
  const { data, error } = await supabase.from('weekly_reports').select(REPORT_SELECT).eq('id', params.id).maybeSingle();
  if (error) throw new ApiError(400, error.message);
  if (!data) throw new ApiError(404, 'Report not found');
  const lines = singleReportLines(data as Row);

  if (query.format === 'pdf') {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    doc.setFontSize(20);
    doc.text('Weekly Report', 105, 20, { align: 'center' });
    doc.setFontSize(12);
    let y = 35;
    for (const line of lines) {
      if (y > 280) {
        doc.addPage();
        y = 20;
      }
      if (typeof line === 'string') {
        if (line) doc.text(line, 15, y);
      } else {
        const wrapped = doc.splitTextToSize(`${line[0]}: ${line[1]}`, 180) as string[];
        doc.text(wrapped, 15, y);
        y += (wrapped.length - 1) * 6;
      }
      y += 7;
    }
    return doc.output('blob');
  }

  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Report Details');
  sheet.addRow(['WEEKLY REPORT']);
  sheet.addRow([]);
  for (const line of lines) sheet.addRow(typeof line === 'string' ? [line] : [`${line[0]}:`, line[1]]);
  sheet.getColumn(1).width = 25;
  sheet.getColumn(2).width = 30;
  return writeXlsx(workbook);
};
