# Copyright 2026 SMWLAB
# License AGPL-3.0 or later (https://www.gnu.org/licenses/agpl).

from datetime import date

from odoo.tests import tagged

from .common import BoardkitDashboardCommon


@tagged("post_install", "-at_install")
class TestDatePresetRanges(BoardkitDashboardCommon):
    def test_ranges_are_inclusive_local_dates(self):
        user = self.env.user
        user.tz = "America/Santiago"
        data = self.env["boardkit.dashboard"].get_dashboard_data(self.dashboard.id)
        ranges = data["date_preset_ranges"]
        self.assertNotIn("none", ranges)
        self.assertNotIn("custom", ranges)
        start, end = (date.fromisoformat(day) for day in ranges["last_month"])
        self.assertEqual(start.day, 1)
        self.assertEqual(end.month, start.month)
        self.assertGreaterEqual(end.day, 28)
        today_start, today_end = ranges["today"]
        self.assertEqual(today_start, today_end)
        # Open-ended presets keep the missing bound empty.
        self.assertFalse(ranges["future"][1])
