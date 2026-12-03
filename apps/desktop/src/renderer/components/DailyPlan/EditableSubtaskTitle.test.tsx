import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditableSubtaskTitle } from "./EditableSubtaskTitle";

afterEach(cleanup);

function setup() {
	const onSave = mock((_title: string) => {});
	const onEditingChange = mock((_editing: boolean) => {});
	const view = render(
		<EditableSubtaskTitle
			title="BP"
			onSave={onSave}
			onEditingChange={onEditingChange}
		/>,
	);
	const input = () => view.getByRole("textbox") as HTMLInputElement;
	return { view, input, onSave, onEditingChange };
}

describe("EditableSubtaskTitle", () => {
	test("Enter saves the trimmed title exactly once and closes the editor", () => {
		const { view, input, onSave, onEditingChange } = setup();
		fireEvent.doubleClick(view.getByText("BP"));
		expect(onEditingChange).toHaveBeenLastCalledWith(true);
		fireEvent.change(input(), { target: { value: "  BP 数据  " } });
		fireEvent.keyDown(input(), { key: "Enter" });
		fireEvent.blur(view.queryByRole("textbox") ?? document.body);
		expect(onSave.mock.calls).toEqual([["BP 数据"]]);
		expect(onEditingChange).toHaveBeenLastCalledWith(false);
		expect(view.queryByRole("textbox")).toBeNull();
	});

	test("blur saves; Esc, empty or unchanged titles do not", () => {
		const { view, input, onSave } = setup();
		const pencil = () => view.getByRole("button", { name: "编辑子目标" });

		fireEvent.click(pencil());
		fireEvent.change(input(), { target: { value: "交付" } });
		fireEvent.keyDown(input(), { key: "Escape" });
		fireEvent.click(pencil());
		fireEvent.change(input(), { target: { value: "   " } });
		fireEvent.blur(input());
		fireEvent.click(pencil());
		fireEvent.blur(input());
		expect(onSave).not.toHaveBeenCalled();

		fireEvent.click(pencil());
		fireEvent.change(input(), { target: { value: "user feedback" } });
		fireEvent.blur(input());
		expect(onSave.mock.calls).toEqual([["user feedback"]]);
	});
});
