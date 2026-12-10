// Copyright 2026 SMWLAB
// License AGPL-3.0 or later (https://www.gnu.org/licenses/agpl).

import {expect, test} from "@odoo/hoot";
import {BoardkitDashboardAction} from "@boardkit_dashboard/dashboard/dashboard_action";
import {patch} from "@web/core/utils/patch";

function actionFixture() {
    // Method-level tests using the actual Odoo module, not a mounted component.
    const action = Object.create(BoardkitDashboardAction.prototype);
    action.itemRequests = new Map();
    action.loadToken = 0;
    action.state = {
        loading: false,
        board: {id: 1, items: [{id: 59}, {id: 64}]},
        itemData: {},
    };
    action.buildParams = () => ({date_preset: "none", dimensions: {test: [8]}});
    action.notification = {add: () => undefined};
    return action;
}

test("Boardkit export context: bank and list keep effective runtime values", () => {
    const action = actionFixture();
    const urls = [];
    const unpatch = patch(window, {open: (url) => urls.push(url)});
    try {
        action.state.itemData[59] = {
            type: "bank_overview",
            selected_journal_id: 42,
        };
        action.state.itemData[64] = {
            type: "list",
            grouped: false,
            sort_field: "amount_total",
            sort_dir: "desc",
            offset: 20,
        };
        for (const format of ["csv", "xlsx"]) {
            action.exportItem({id: 59}, format);
            const bank = JSON.parse(
                new URL(urls.at(-1), location.origin).searchParams.get("params")
            );
            expect(bank.bank_journal_id).toBe(42);
            expect(bank.dimensions).toEqual({test: [8]});
            action.exportItem({id: 64}, format);
            const list = JSON.parse(
                new URL(urls.at(-1), location.origin).searchParams.get("params")
            );
            expect(list.sort_field).toBe("amount_total");
            expect(list.sort_dir).toBe("desc");
            expect(list.offset).toBe(undefined);
            expect(list.bank_journal_id).toBe(undefined);
        }
    } finally {
        unpatch();
    }
});

test("Boardkit export context: blocked while loading or failed", async () => {
    const action = actionFixture();
    const urls = [];
    const unpatch = patch(window, {open: (url) => urls.push(url)});
    let complete = null;
    action.orm = {
        call: () =>
            new Promise((resolve) => {
                complete = resolve;
            }),
    };
    action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 1};
    try {
        const pending = action.reloadItem(59, {bank_journal_id: 42});
        action.exportItem({id: 59}, "csv");
        expect(urls.length).toBe(0);
        complete({error: "Synthetic failure"});
        await pending;
        action.exportItem({id: 59}, "csv");
        expect(urls.length).toBe(0);
    } finally {
        unpatch();
    }
});

test("Boardkit export context: newer card wins over old batch", async () => {
    const action = actionFixture();
    let complete = null;
    action.orm = {
        call: (model, method) =>
            method === "get_items_data"
                ? new Promise((resolve) => {
                      complete = resolve;
                  })
                : Promise.resolve({type: "bank_overview", selected_journal_id: 42}),
    };
    const pending = action.loadItemsData();
    await action.reloadItem(59, {bank_journal_id: 42});
    complete({
        59: {type: "bank_overview", selected_journal_id: 1},
        64: {type: "list", total: 3},
    });
    await pending;
    expect(action.state.itemData[59].selected_journal_id).toBe(42);
    expect(action.state.itemData[64].total).toBe(3);
});
