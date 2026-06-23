# Τεστ Ασφαλιστικού Πράκτορα

Απλή static web εφαρμογή με 600 ερωτήσεις πολλαπλής επιλογής από το αρχείο Excel.

## Περιεχόμενα

- 6 τεστ των 100 ερωτήσεων
- 2 τεστ των 300 ερωτήσεων
- 1 μεγάλο τεστ με 600 ερωτήσεις
- τεστ λαθών με αποθήκευση στον browser

## Τοπική εκτέλεση

```bash
python -m http.server 3000
```

Μετά ανοίξτε `http://localhost:3000`.

## Ενημέρωση ερωτήσεων από το Excel

```bash
python scripts/extract_questions.py
```

Το script χρησιμοποιεί την κόκκινη απάντηση όταν υπάρχει και ελέγχει ότι συμφωνεί με το γράμμα στη στήλη B.

## Vercel

Το project είναι static και δεν χρειάζεται build command.

- Framework Preset: Other
- Build Command: κενό
- Output Directory: κενό ή `.`
