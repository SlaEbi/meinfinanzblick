# -*- coding: utf-8 -*-
"""Erstellt die Kurzanleitung zur Rentenplanung als PDF (Stil wie die Installationsanleitung)."""
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import (
    HRFlowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

PROJECT = Path(__file__).resolve().parents[1]
OUT = PROJECT / "docs" / "MeinFinanzblick_Kurzanleitung_Rentenplanung.pdf"

GOLD   = colors.HexColor("#C9A84C")
DARK   = colors.HexColor("#1A1A1A")
MUTED  = colors.HexColor("#666666")
STRIPE = colors.HexColor("#F9F7F2")
BORDER = colors.HexColor("#E0DDD5")
BREITE = 16.2 * cm


def make_styles():
    return {
        "title":    ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=22, leading=27, textColor=DARK, spaceAfter=6, alignment=TA_LEFT),
        "subtitle": ParagraphStyle("subtitle", fontName="Helvetica", fontSize=11, leading=15, textColor=MUTED, spaceAfter=14),
        "section":  ParagraphStyle("section", fontName="Helvetica-Bold", fontSize=9.5, leading=13, textColor=GOLD, spaceAfter=5, spaceBefore=4),
        "heading":  ParagraphStyle("heading", fontName="Helvetica-Bold", fontSize=13, leading=17, textColor=DARK, spaceAfter=6),
        "body":     ParagraphStyle("body", fontName="Helvetica", fontSize=9.5, textColor=DARK, spaceAfter=4, leading=13.5),
        "cell":     ParagraphStyle("cell", fontName="Helvetica", fontSize=9, textColor=DARK, leading=12),
        "cellb":    ParagraphStyle("cellb", fontName="Helvetica-Bold", fontSize=9, textColor=DARK, leading=12),
        "hint":     ParagraphStyle("hint", fontName="Helvetica-Oblique", fontSize=9.5, textColor=MUTED, spaceAfter=4, leading=13.5),
        "footer":   ParagraphStyle("footer", fontName="Helvetica", fontSize=8.5, textColor=MUTED, alignment=TA_CENTER),
    }


def tabelle(zeilen, s, breiten=(4.6 * cm, BREITE - 4.6 * cm)):
    t = Table([[Paragraph(a, s["cellb"]), Paragraph(b, s["cell"])] for a, b in zeilen], colWidths=list(breiten))
    t.setStyle(TableStyle([
        ("BACKGROUND",    (0, 0), (-1, -1), STRIPE),
        ("TOPPADDING",    (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING",   (0, 0), (-1, -1), 9),
        ("RIGHTPADDING",  (0, 0), (-1, -1), 9),
        ("LINEBELOW",     (0, 0), (-1, -2), 0.5, BORDER),
        ("VALIGN",        (0, 0), (-1, -1), "TOP"),
    ]))
    return t


def liste(punkte, s):
    t = Table([[f"{i}.", Paragraph(p, s["body"])] for i, p in enumerate(punkte, 1)],
              colWidths=[0.7 * cm, BREITE - 0.7 * cm])
    t.setStyle(TableStyle([
        ("FONTNAME",      (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTSIZE",      (0, 0), (0, -1), 10),
        ("TEXTCOLOR",     (0, 0), (0, -1), GOLD),
        ("TOPPADDING",    (0, 0), (-1, -1), 1),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
        ("LEFTPADDING",   (0, 0), (-1, -1), 0),
        ("VALIGN",        (0, 0), (-1, -1), "TOP"),
    ]))
    return t


def abschnitt(story, s, marke, titel, *inhalt):
    story.append(KeepTogether([Paragraph(marke, s["section"]), Paragraph(titel, s["heading"]), *inhalt[:2]]))
    story.extend(inhalt[2:])
    story.append(Spacer(1, 8))


def build():
    doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=2.4 * cm, rightMargin=2.4 * cm,
                            topMargin=1.8 * cm, bottomMargin=1.8 * cm,
                            title="Kurzanleitung Rentenplanung", author="MeinFinanzblick")
    s = make_styles()
    story = [
        Paragraph("MeinFinanzblick", s["title"]),
        Paragraph("Kurzanleitung &middot; Rentenplanung", s["subtitle"]),
        HRFlowable(width="100%", thickness=1.5, color=GOLD, spaceAfter=16),
        Paragraph(
            "Die Rentenplanung beantwortet eine Frage: <b>Reichen Renten und Vermögen für den Ruhestand "
            "&ndash; und wie lange?</b> Sie sammelt alle Renten und Verträge, zieht Steuer sowie Kranken- "
            "und Pflegeversicherung ab und vergleicht das Netto mit dem Bedarf. Alle Beträge erscheinen in "
            "<b>heutiger Kaufkraft</b>: 2.000 &euro; im Jahr 2045 bedeuten, was 2.000 &euro; heute wert sind.",
            s["body"]),
        Paragraph("Einmal einrichten dauert etwa 20 Minuten. Danach genügt ein Blick pro Jahr, "
                  "wenn die neuen Renteninformationen kommen.", s["hint"]),
        Spacer(1, 12),
    ]

    abschnitt(story, s, "SCHRITT 1", "Eckdaten eintragen",
        Paragraph("Menüpunkt <b>Rentenplanung</b> &rarr; oben rechts <b>Eckdaten</b>. Wichtig sind vor allem "
                  "Geburtsdaten und Bedarf &ndash; alles andere hat sinnvolle Vorgaben.", s["body"]),
        tabelle([
            ("Geburtsdaten, Renteneintritt",
             "Leer gelassener Renteneintritt = Regelaltersgrenze (für Jahrgang 1964 und jünger: 67). "
             "Früher oder später ist möglich; Abschläge und Zuschläge rechnet die App selbst."),
            ("Monatlicher Bedarf",
             "Was ihr beide im Ruhestand netto im Monat braucht, in heutigen Euro. "
             "Faustregel: 70&ndash;80 % des heutigen Haushaltsnettos."),
            ("Vermögen für den Ruhestand",
             "<b>Heute vorhanden</b> (Link <i>Konten + Depots übernehmen</i> holt den aktuellen Stand), "
             "<b>Sparrate</b> bis Rentenbeginn und drei Renditen (pessimistisch / neutral / optimistisch), "
             "nominal und nach Kosten."),
            ("Schwankung der Rendite",
             "Nur für die Monte-Carlo-Simulation. Anhalt: Tagesgeld 0&ndash;1 %, Mischdepot 60/40 etwa 10 %, "
             "reines Aktien-ETF-Depot 15&ndash;18 %."),
            ("Wenn einer von uns stirbt",
             "Arbeitseinkommen netto beider Partner, Risiko-Lebensversicherungen mit Laufzeit, und welcher "
             "Anteil des Bedarfs für den Hinterbliebenen gilt (Vorgabe 75 %)."),
            ("Steuer &amp; Krankenversicherung",
             "Pflichtversichert in der Rentner-KV (KVdR), freiwillig gesetzlich oder privat; Zusatzbeitrag, "
             "Pflegeversicherung, Kirchensteuer, Inflation. Die Vorgaben passen für die meisten."),
        ], s),
    )

    abschnitt(story, s, "SCHRITT 2", "Rentenbausteine erfassen",
        Paragraph("<b>Baustein erfassen</b> &ndash; ein Eintrag je Rente oder Vertrag. Die Werte stehen in den "
                  "jährlichen Mitteilungen:", s["body"]),
        tabelle([
            ("Gesetzliche Rente",
             "Renteninformation der DRV: <i>Höhe Ihrer künftigen Regelaltersrente</i> als Rente mtl. brutto, "
             "<i>Höhe der bereits erreichten Rente</i> als bereits erreichte Rente, dazu die "
             "<i>Rente wegen voller Erwerbsminderung</i>. Betrag gilt in: heutiger Kaufkraft."),
            ("Basisrente / Pension",
             "Standmitteilung des Rürup-Vertrags bzw. Versorgungsauskunft des Dienstherrn."),
            ("Betriebliche Altersvorsorge",
             "Jahresmitteilung von Direktversicherung, Pensionskasse oder Arbeitgeber. Gibt es ein "
             "Kapitalwahlrecht, den Kapitalbetrag eintragen &ndash; die App vergleicht dann Kapital und Rente."),
            ("Private Vorsorge",
             "Private Rentenversicherung: Rente mtl. und Beginn. Kapital-Lebensversicherung: Auszahlung "
             "<i>Kapital</i>, Kapital und eingezahlte Beiträge (für die Steuer auf den Ertrag)."),
            ("Im Todesfall",
             "Hinterbliebenenrente in % (z. B. 60 % bei einer bAV) und Todesfallleistung vor Auszahlung. "
             "Diese Angaben speisen die Hinterbliebenen-Rechnung und das Notfall-PDF."),
        ], s),
        Spacer(1, 6),
        Paragraph("Besteuerung und Krankenversicherung stehen auf <i>Automatisch</i> und passen zur Art des "
                  "Bausteins. Nur ändern, wenn der Vertrag erkennbar anders behandelt wird. Garantierte "
                  "Rente und Dynamik sind optional.", s["hint"]),
    )

    abschnitt(story, s, "SCHRITT 3", "Ergebnis lesen",
        Paragraph("Die Seite rechnet sofort nach jeder Änderung neu. Von oben nach unten:", s["body"]),
        tabelle([
            ("Kennzahlen",
             "Rentenbeginn je Person, Netto mtl., <b>Rentenlücke</b> (oder Überschuss), Kapitalbedarf zum "
             "Schließen der Lücke und ob das Vermögen bis zum Planungsende reicht."),
            ("Einkommen im Ruhestand je Jahr",
             "Gestapelte Renten je Jahr mit Netto- und Bedarfslinie. Umschalter: heutige Kaufkraft oder "
             "nominal (Euro des jeweiligen Jahres)."),
            ("Meilensteine",
             "Rentenbeginne, Kapitalauszahlungen und Vertragsenden in zeitlicher Reihenfolge."),
            ("Vermögen im Ruhestand",
             "Vermögensverlauf mit den drei Renditen &ndash; wie lange reicht das Geld?"),
            ("Monte-Carlo-Simulation",
             "1.000 zufällige Börsenverläufe. <b>Erfolgsquote</b>: in wie vielen davon das Geld bis zum "
             "Planungsende reicht. Ziel: 90 % oder mehr. Die App nennt die <b>Sparrate für 90 % "
             "Sicherheit</b>."),
            ("Rentenbeginn im Vergleich",
             "Beginn mit 63 bis 70: Rente in %, Netto, Lücke, Vermögen und Netto-Renten über das ganze "
             "Leben. Für jede Person umschaltbar."),
            ("Kapital oder Rente?",
             "Für jeden Baustein mit Kapitalwahlrecht: bis zu welchem Alter das Kapital vorn liegt "
             "(Break-even) &ndash; Steuer und Krankenversicherung eingerechnet."),
            ("Wenn einer von uns stirbt",
             "Versorgung des Hinterbliebenen bei Tod jetzt, bei Rentenbeginn und mit 80: Witwenrente "
             "(nach Einkommensanrechnung), weitere Renten, Lücke, Einmalzahlungen."),
        ], s),
    )

    abschnitt(story, s, "NOTFALL", "Verknüpfung mit Notfall &amp; Nachlass",
        Paragraph("Die Ansicht <b>Notfall &amp; Nachlass</b> zeigt oben die <i>Versorgung im Todesfall</i>. "
                  "Das Notfall-PDF enthält einen Abschnitt zur Altersvorsorge: alle Verträge mit Leistung im "
                  "Todesfall, die Zahlen für beide Fälle und die ersten Schritte &ndash; Vorschuss auf das "
                  "Sterbevierteljahr innerhalb von 30 Tagen beim Renten Service der Post beantragen, "
                  "Witwenrente innerhalb von 12 Monaten, Versicherer informieren.", s["body"]),
    )

    abschnitt(story, s, "PFLEGE", "Einmal im Jahr",
        liste([
            "Neue Renteninformation und Standmitteilungen eintragen (Feld <i>Stand der Mitteilung</i> "
            "zeigt, wie alt ein Wert ist).",
            "Vermögen über <i>Konten + Depots übernehmen</i> aktualisieren, Sparrate prüfen.",
            "Bedarf anpassen, wenn sich die Lebensumstände ändern.",
            "Erfolgsquote und Rentenlücke mit dem Vorjahr vergleichen.",
        ], s),
    )

    abschnitt(story, s, "GRENZEN", "Was die Rechnung vereinfacht",
        Paragraph("Die Rentenplanung ist eine sorgfältige Schätzung, keine Rentenberatung. Bewusst "
                  "vereinfacht: Steuertarif von heute, Inflation fest, Renditejahre in der Simulation "
                  "unabhängig voneinander, keine Waisenrente und kein Rentensplitting, Wartezeiten gelten "
                  "als erfüllt. Für verbindliche Auskünfte: Deutsche Rentenversicherung "
                  "(kostenlose Beratung) und Steuerberater.", s["body"]),
    )

    story += [
        Spacer(1, 6),
        HRFlowable(width="100%", thickness=0.5, color=BORDER, spaceAfter=8),
        Paragraph("MeinFinanzblick &middot; Privates Finanz-Dashboard &middot; Alle Daten bleiben lokal auf deinem Mac",
                  s["footer"]),
    ]
    doc.build(story)
    print(f"PDF erstellt: {OUT}")


if __name__ == "__main__":
    build()
