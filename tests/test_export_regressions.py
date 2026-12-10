"""Synthetic method tests without Odoo; sandbox ORM checks remain separate."""

import ast
import codecs
import csv
import io
import math
import re
import sys
import unittest
import zipfile
from decimal import Decimal, localcontext
from pathlib import Path
from types import SimpleNamespace
from xml.etree import ElementTree as ET

import xlsxwriter

ROOT = Path(__file__).resolve().parents[1]
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


class OdooWorkbook(xlsxwriter.Workbook):
    """Mirror OCB 18 tools.misc's worksheet-name sanitizer, not ORM behavior."""

    def add_worksheet(self, name=None, **kwargs):
        if name:
            name = re.sub(r"[\[\]:*?/\\]", "", name)[:31]
        return super().add_worksheet(name, **kwargs)


def methods(relative, class_name, names, base=object):
    tree = ast.parse((ROOT / relative).read_text())
    source = next(
        n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == class_name
    )
    body = [
        n for n in source.body if isinstance(n, ast.FunctionDef) and n.name in names
    ]
    if not body:
        body = [ast.Pass()]
    node = ast.ClassDef(
        name=class_name,
        bases=[ast.Name(id="Base", ctx=ast.Load())],
        keywords=[],
        body=body,
        decorator_list=[],
    )
    space = {
        "Base": base,
        "io": io,
        "codecs": codecs,
        "csv": csv,
        "FORMULA_PREFIXES": ("=", "+", "-", "@"),
        "xlsxwriter": SimpleNamespace(Workbook=OdooWorkbook),
        "Decimal": Decimal,
        "math": math,
        "sys": sys,
        "_": lambda s: s,
        "SINGLE_VALUE_TYPES": {"tile", "headline"},
        "EXPORT_MAX_ROWS": 65000,
    }
    exec(  # noqa: S102 - execute only methods from fixed repository source paths
        compile(
            ast.fix_missing_locations(ast.Module(body=[node], type_ignores=[])),
            str(ROOT / relative),
            "exec",
        ),
        space,
    )
    return space[class_name]


Controller = methods(
    "boardkit_dashboard/controllers/main.py",
    "BoardkitDashboardController",
    {"_to_xlsx", "_to_csv", "_neutralize_formula"},
)
BaseItem = methods(
    "boardkit_dashboard/models/boardkit_dashboard_item.py",
    "BoardkitDashboardItem",
    {"_get_export_rows", "_get_list_data"},
)
BankItem = methods(
    "boardkit_dashboard_account/models/boardkit_dashboard_item.py",
    "BoardkitDashboardItem",
    {"_get_export_rows"},
    BaseItem,
)


def cells(blob):
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        assert z.testzip() is None
        strings = []
        if "xl/sharedStrings.xml" in z.namelist():
            strings = [
                "".join(n.itertext())
                for n in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(
                    "s:si", NS
                )
            ]
        root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        result = {}
        for cell in root.findall(".//s:c", NS):
            assert cell.find("s:f", NS) is None
            value = cell.findtext("s:v", namespaces=NS)
            result[cell.get("r")] = (
                cell.get("t", "n"),
                strings[int(value)] if cell.get("t") == "s" else value,
            )
        return result


class ExportRegressions(unittest.TestCase):
    def test_invoice_templates_disclose_currency_and_state(self):
        import json

        for filename in [
            "boardkit_dashboard_templates.xml",
            "boardkit_dashboard_templates_es_cl.xml",
        ]:
            root = ET.parse(ROOT / "boardkit_dashboard_account/data" / filename)
            lists = []
            for field in root.findall(".//field[@name='payload']"):
                for dashboard in json.loads(field.text)["dashboards"]:
                    lists.extend(
                        item
                        for item in dashboard["items"]
                        if item.get("item_type") == "list"
                        and item.get("model") == "account.move"
                    )
            self.assertTrue(lists)
            for item in lists:
                with self.subTest(file=filename):
                    self.assertIn("currency_id", item["list_columns"])
                    self.assertIn("state", item["list_columns"])
                    self.assertIn("amount_total", item["list_columns"])
                    self.assertNotIn("posted", item["domain"])

    def test_high_precision_numbers_are_literal_text(self):
        values = [
            123456.78901234567,
            12345678901234567,
            Decimal("123456.789012345678901234"),
            -123456.78901234567,
            1e-310,
        ]
        with localcontext() as context:
            context.prec = 7
            got = cells(
                Controller._to_xlsx(
                    {
                        "name": "Synthetic",
                        "headers": ["Value"],
                        "rows": [[v] for v in values],
                    }
                )
            )
        for row, value in enumerate(values, 2):
            with self.subTest(value=value):
                self.assertEqual(got[f"A{row}"], ("s", str(value)))

    def test_safe_numbers_bool_and_formula_text(self):
        got = cells(
            Controller._to_xlsx(
                {
                    "name": "Synthetic",
                    "headers": ["=HEADER()"],
                    "rows": [[13.25], [-42], [True], ["=1+1"], [None]],
                }
            )
        )
        self.assertEqual(got["A1"], ("s", "=HEADER()"))
        self.assertEqual(got["A2"], ("n", "13.25"))
        self.assertEqual(got["A3"], ("n", "-42"))
        self.assertEqual(got["A4"], ("b", "1"))
        self.assertEqual(got["A5"], ("s", "=1+1"))
        self.assertNotIn("A6", got)

    def test_nonfinite_is_not_exported_as_money(self):
        for value in [float("inf"), float("nan"), Decimal("NaN")]:
            with self.subTest(value=value), self.assertRaises((ValueError, TypeError)):
                Controller._to_xlsx(
                    {"name": "Synthetic", "headers": ["Value"], "rows": [[value]]}
                )

    def bank(self, selected=True):
        item = BankItem()
        item.item_type = "bank_overview"
        item.group_by_field_id = SimpleNamespace(field_description=False)
        summary = {
            "id": 7,
            "name": "Synthetic bank",
            "balance": 19.5,
            "currency": {"code": "USD"},
            "number_to_reconcile": 2,
            "number_to_check": 1,
        }
        payload = {
            "selected_journal": summary if selected else False,
            "transactions": [
                {
                    "id": 9,
                    "date": "2024-01-02",
                    "label": "=untrusted",
                    "amount": -2.5,
                    "currency": {"code": "EUR"},
                    "status": "to_check",
                }
            ]
            if selected
            else [],
            "refreshed_at": "2024-01-03 00:00:00",
        }
        item._get_data = lambda params: payload
        return item

    def test_bank_exports_selected_summary_and_visible_transactions(self):
        headers, rows = self.bank()._get_export_rows({"bank_journal_id": 7})
        records = [dict(zip(headers, r, strict=True)) for r in rows]
        self.assertEqual(len(records), 2)
        self.assertEqual(records[0]["Balance"], 19.5)
        self.assertIsNone(records[0]["Amount"])
        self.assertEqual(records[0]["Currency"], "USD")
        self.assertEqual(records[1]["Amount"], -2.5)
        self.assertEqual(records[1]["Currency"], "EUR")
        self.assertEqual(records[1]["Statement line ID"], 9)
        self.assertEqual(records[1]["Status"], "to_check")
        self.assertIn("10", records[0]["Scope"])
        self.assertIn("not filtered", records[0]["Scope"])
        self.assertEqual(records[1]["Label"], "=untrusted")

    def test_empty_bank_does_not_invent_zero_balance(self):
        headers, rows = self.bank(False)._get_export_rows({})
        row = dict(zip(headers, rows[0], strict=True))
        self.assertIsNone(row["Balance"])
        self.assertIsNone(row["Amount"])
        self.assertIn("No accessible", row["Scope"])

    def test_bank_override_delegates_other_types(self):
        item = self.bank()
        item.item_type = "tile"
        item.name = "Synthetic count"
        item._get_data = lambda params: {"value": 3, "count": 3}
        self.assertEqual(item._get_export_rows({})[1], [["Synthetic count", 3, 3]])

    def test_list_has_unique_tiebreaker(self):
        class Columns(list):
            def filtered(self, field):
                return self

            def mapped(self, field):
                return [getattr(r, field) for r in self]

        fields = Columns(
            [
                SimpleNamespace(
                    name="name", field_description="Name", ttype="char", store=True
                ),
                SimpleNamespace(
                    name="id", field_description="ID", ttype="integer", store=True
                ),
            ]
        )
        calls = []
        model = SimpleNamespace(
            _order="name asc",
            search=lambda domain, **kwargs: calls.append(kwargs) or [],
            search_count=lambda domain: 0,
        )
        item = BaseItem()
        item.list_type = "ungrouped"
        item._source_model = lambda: model
        item._build_domain = lambda params: []
        item.list_column_ids = SimpleNamespace(
            sorted=lambda key: SimpleNamespace(field_id=fields)
        )
        item.sort_field_id = SimpleNamespace(name="name")
        item.sort_dir = "desc"
        item.page_size = 1
        for params in [
            {},
            {"no_pagination": True},
            {"sort_field": "name", "sort_dir": "asc"},
        ]:
            item._get_list_data(params)
        self.assertEqual(
            [c["order"] for c in calls],
            ["name desc, id desc", "name desc, id desc", "name asc, id asc"],
        )
        item._get_list_data({"sort_field": "id", "sort_dir": "desc"})
        self.assertEqual(calls[-1]["order"], "id desc")
        item.sort_field_id = False
        item._get_list_data({})
        self.assertEqual(calls[-1]["order"], "name asc, id asc")


if __name__ == "__main__":
    unittest.main()
