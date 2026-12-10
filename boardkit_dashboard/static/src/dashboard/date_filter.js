// Copyright 2026 - TODAY, Marcel Savegnago <marcel.savegnago@escodoo.com.br>
// License AGPL-3.0 or later (https://www.gnu.org/licenses/agpl).

import {Component, useState} from "@odoo/owl";
import {DateTimeInput} from "@web/core/datetime/datetime_input";
import {DateTimePicker} from "@web/core/datetime/datetime_picker";
import {Dropdown} from "@web/core/dropdown/dropdown";
import {formatDate} from "@web/core/l10n/dates";
import {useDropdownState} from "@web/core/dropdown/dropdown_hooks";

const {DateTime} = luxon;

/**
 * Compact period selector: one button shows the active period; its panel
 * lists the quick periods beside "From/To" inputs and a range calendar.
 * Nothing changes until "Save", so browsing periods never reloads the board.
 */
export class DateFilter extends Component {
    static template = "boardkit_dashboard.DateFilter";
    static components = {Dropdown, DateTimeInput, DateTimePicker};
    static props = {
        presets: Array,
        value: Object,
        onChange: Function,
        ranges: {type: Object, optional: true},
    };

    setup() {
        this.dropdown = useDropdownState();
        this.draft = useState({preset: "none", from: false, to: false, focus: 0, view: 0});
    }

    get quickPresets() {
        return this.props.presets.filter(([key]) => key !== "custom");
    }

    get currentLabel() {
        const {preset, from, to} = this.props.value;
        if (preset === "custom" && from && to) {
            return `${formatDate(from)} – ${formatDate(to)}`;
        }
        const entry = this.props.presets.find(([key]) => key === (preset || "none"));
        return entry ? entry[1] : preset;
    }

    presetRange(key) {
        const range = (this.props.ranges || {})[key];
        if (!range) {
            return [false, false];
        }
        return range.map((day) => (day ? DateTime.fromISO(day) : false));
    }

    onOpened() {
        const {preset, from, to} = this.props.value;
        const [presetFrom, presetTo] =
            preset === "custom" ? [from, to] : this.presetRange(preset);
        Object.assign(this.draft, {
            preset: preset || "none",
            from: presetFrom || false,
            to: presetTo || false,
            focus: 0,
            view: this.draft.view + 1,
        });
    }

    selectPreset(key) {
        const [from, to] = this.presetRange(key);
        // Remount the calendar so it shows the month where the period starts.
        Object.assign(this.draft, {preset: key, from, to, focus: 0, view: this.draft.view + 1});
    }

    setFrom(value) {
        Object.assign(this.draft, {
            preset: "custom",
            from: value || false,
            focus: 1,
            view: this.draft.view + 1,
        });
        if (this.draft.to && value && this.draft.to < value) {
            this.draft.to = false;
        }
    }

    setTo(value) {
        Object.assign(this.draft, {preset: "custom", to: value || false, focus: 0});
        if (this.draft.from && value && value < this.draft.from) {
            this.draft.to = this.draft.from;
            this.draft.from = value;
        }
    }

    /** First click sets the start, the second the end (as in Bsale). */
    onCalendarSelect(value) {
        const picked = Array.isArray(value) ? value[this.draft.focus] : value;
        if (!picked) {
            return;
        }
        if (this.draft.focus === 0) {
            Object.assign(this.draft, {preset: "custom", from: picked, to: false, focus: 1});
        } else {
            this.setTo(picked);
        }
    }

    get canSave() {
        const {preset, from, to} = this.draft;
        return preset !== "custom" || Boolean(from && to);
    }

    discard() {
        this.dropdown.close();
    }

    save() {
        if (!this.canSave) {
            return;
        }
        const {preset, from, to} = this.draft;
        if (preset === "custom") {
            this.props.onChange({preset, from, to, apply: true});
        } else {
            this.props.onChange({preset, from: false, to: false, apply: true});
        }
        this.dropdown.close();
    }
}
