"""Builds the Doorstep event import template (Nathan, 14 Dec 2026).

    python3 scripts/event-template/gen.py

Writes public/templates/doorstep-event-import-template.xlsx and .csv (served at /templates/ for the
staff import page) and tests/unit/fixtures/event-import-filled.xlsx (a filled-in copy the tests read).
The headers must match COLUMNS in src/lib/eventImport.ts: tests/unit/event-import.test.ts checks it.
"""
import csv
import datetime as dt
import os
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CATEGORIES = ['Theatre', 'Music', 'Comedy', 'Ballet & Opera', 'Classical', 'Jazz & Blues', 'Club nights', 'Quiz & games', 'Family', 'Talks']

# (header, required, what to enter, width, kind)
COLUMNS = [
    ('Event title*', True, 'As customers will see it. Never use the word "free".', 34, 'text'),
    ('Category*', True, 'Pick from the list: ' + ', '.join(CATEGORIES) + '.', 16, 'category'),
    ('Venue name*', True, 'Matched to an existing Doorstep venue by name and city. Spell it the same way each time.', 22, 'text'),
    ('Venue city*', True, 'Town or city.', 14, 'text'),
    ('Venue postcode', False, 'Only needed for a venue that is new to Doorstep (it is then created).', 14, 'text'),
    ('Venue address', False, 'Street address, for a new venue.', 24, 'text'),
    ('Date*', True, 'DD/MM/YYYY, e.g. 14/02/2027. Today or later.', 12, 'date'),
    ('Doors time*', True, '24-hour HH:MM, venue local time, e.g. 19:00.', 11, 'time'),
    ('Start time*', True, '24-hour HH:MM, at or after doors, e.g. 19:45.', 11, 'time'),
    ('Description', False, 'Up to 4,000 characters. Never use the word "free".', 40, 'text'),
    ('Image URL', False, 'https:// link to the artwork (no baked-in text). Can be added later.', 28, 'text'),
    ('Promoter', False, 'Who is putting the show on. Staff only, not shown to customers.', 18, 'text'),
    ('Ticket type*', True, 'e.g. Standard, Front row, Family. One row per ticket type: for another ticket type, add a row underneath with only the ticket columns filled in.', 16, 'text'),
    ('Total price £ (fees included)*', True, 'What the customer pays per ticket, all fees included, e.g. 12.50. This is the price customers see.', 16, 'money'),
    ('Booking fee £ (part of total)', False, 'The part of the total that is our booking fee, e.g. 1.50. Blank means 0.', 16, 'money'),
    ('Face value £', False, 'The original ticket price, if known. Staff only.', 12, 'money'),
    ('Tickets available*', True, 'How many of this ticket type we can sell (1 or more).', 12, 'int'),
    ('Max tickets per account', False, '1 to 50. Blank means 6. Raise it for family block bookings (e.g. ice shows).', 14, 'int'),
    ('Status', False, 'Draft (default, hidden from customers) or On sale (live as soon as it is imported).', 11, 'status'),
    ('Visibility', False, 'Public (default, listed on Doorstep) or Unlisted (reachable by link only).', 11, 'visibility'),
]

INK = PatternFill('solid', fgColor='1A1030')
CANVAS = PatternFill('solid', fgColor='FCFAF8')
HEAD = Font(name='Arial', bold=True, color='FFFFFF')
BODY = Font(name='Arial')
ROWS = 500
FORMATS = {'date': 'DD/MM/YYYY', 'time': 'HH:MM', 'money': '0.00', 'int': '0'}


def events_sheet(ws, rows=()):
    ws.title = 'Events'
    for i, (h, req, help_, width, kind) in enumerate(COLUMNS, start=1):
        c = ws.cell(row=1, column=i, value=h)
        c.fill, c.font = INK, HEAD
        c.alignment = Alignment(wrap_text=True, vertical='center')
        c.comment = Comment(('Required. ' if req else 'Optional. ') + help_, 'Doorstep')
        ws.column_dimensions[c.column_letter].width = width
        for r in range(2, ROWS + 2):
            cell = ws.cell(row=r, column=i)
            cell.font = BODY
            if kind in FORMATS:
                cell.number_format = FORMATS[kind]
    ws.row_dimensions[1].height = 34
    ws.freeze_panes = 'B2'
    lists = {'category': '"' + ','.join(CATEGORIES) + '"', 'status': '"Draft,On sale"', 'visibility': '"Public,Unlisted"'}
    for i, (_, _, _, _, kind) in enumerate(COLUMNS, start=1):
        if kind in lists:
            dv = DataValidation(type='list', formula1=lists[kind], allow_blank=True, showErrorMessage=True,
                                errorTitle='Not on the list', error='Pick a value from the list.')
            col = ws.cell(row=1, column=i).column_letter
            dv.add(f'{col}2:{col}{ROWS + 1}')
            ws.add_data_validation(dv)
    for r, values in enumerate(rows, start=2):
        for i, v in enumerate(values, start=1):
            if v is not None and v != '':
                ws.cell(row=r, column=i, value=v)


def example_rows():
    d1 = dt.date.today() + dt.timedelta(days=60)
    d2 = dt.date.today() + dt.timedelta(days=75)
    return [
        ['Late Laughs Comedy Club', 'Comedy', 'The Globe', 'Cardiff', '', '', d1, dt.time(19, 0), dt.time(19, 45),
         'Four of the best acts on the circuit, hosted by a local favourite.', '', 'Example Promotions',
         'Standard', 12.5, 1.5, 18, 40, 6, 'Draft', 'Public'],
        ['', '', '', '', '', '', '', '', '', '', '', '',
         'Front row', 18, 2, 25, 10, '', '', ''],
        ['Winter Ice Spectacular', 'Family', 'Riverside Arena', 'Bristol', 'BS1 4XX', '1 Harbour Way', d2, dt.time(13, 0), dt.time(14, 0),
         'A family afternoon on the ice.', '', 'Example Promotions',
         'Family ticket', 5, 0.5, 15, 200, 12, 'On sale', 'Unlisted'],
    ]


def build(path, filled=False):
    wb = Workbook()
    rows = example_rows() if filled else ()
    events_sheet(wb.active, rows)
    if not filled:
        how = wb.create_sheet('How to fill in')
        how['A1'] = 'Doorstep event import template'
        how['A1'].font = Font(name='Arial', bold=True, size=14)
        how['A2'] = ('Fill in the Events tab, one row per ticket type. Rows with the same title, venue, city, date and start time '
                     'are one event. Upload it at doorsteptickets.com/ops/events. You will see a preview and any problems by row '
                     'before anything is added, and nothing is added until you press Import.')
        how['A3'] = 'Prices are always the TOTAL the customer pays, fees included. Never write "free" anywhere: a £0 ticket shows as "£0.00 total, fees included".'
        for cell in ('A2', 'A3'):
            how[cell].alignment = Alignment(wrap_text=True, vertical='top')
            how[cell].font = BODY
        how.merge_cells('A2:D2'); how.merge_cells('A3:D3')
        how.row_dimensions[2].height = 48; how.row_dimensions[3].height = 32
        for i, h in enumerate(['Column', 'Required?', 'What to enter'], start=1):
            c = how.cell(row=5, column=i, value=h); c.fill, c.font = INK, HEAD
        for r, (h, req, help_, _, _) in enumerate(COLUMNS, start=6):
            how.cell(row=r, column=1, value=h.replace('*', '')).font = Font(name='Arial', bold=True)
            how.cell(row=r, column=2, value='Yes' if req else 'No').font = BODY
            c = how.cell(row=r, column=3, value=help_); c.font = BODY; c.alignment = Alignment(wrap_text=True, vertical='top')
        how.column_dimensions['A'].width = 30; how.column_dimensions['B'].width = 11
        how.column_dimensions['C'].width = 90; how.column_dimensions['D'].width = 4
        ex = wb.create_sheet('Example')
        events_sheet(ex, example_rows())
        ex.title = 'Example'
        ex.sheet_properties.tabColor = 'C9C2D6'
        how.sheet_properties.tabColor = '1A1030'
    wb.save(path)


if __name__ == '__main__':
    out = os.path.join(ROOT, 'public', 'templates')
    os.makedirs(out, exist_ok=True)
    build(os.path.join(out, 'doorstep-event-import-template.xlsx'))
    with open(os.path.join(out, 'doorstep-event-import-template.csv'), 'w', newline='', encoding='utf-8') as f:
        csv.writer(f, lineterminator='\r\n').writerow([c[0] for c in COLUMNS])
    fx = os.path.join(ROOT, 'tests', 'unit', 'fixtures')
    os.makedirs(fx, exist_ok=True)
    build(os.path.join(fx, 'event-import-filled.xlsx'), filled=True)
    print('wrote templates and fixture')
