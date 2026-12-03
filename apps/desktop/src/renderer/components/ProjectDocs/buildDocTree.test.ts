import { expect, test } from "bun:test";
import { allBranchKeys, ancestorKeys, buildDocTree } from "./buildDocTree";

const doc = (
	id: string,
	name: string,
	folderPath = "",
	parentId: string | null = null,
	projectName = "大数据工程",
) => ({
	id,
	name,
	projectName,
	folderPath,
	parentId,
});

test("groups by folder, sorts numerically, nests child reports and counts subtrees", () => {
	const tree = buildDocTree(
		[
			doc("a", "00. 全景导览"),
			doc("b", "10-1. 后面"),
			doc("c", "02-1. MapReduce", "02. 离线计算引擎"),
			doc("d", "01-1. HDFS", "01. 底层基石"),
			doc("e", "02-1-附录", "02. 离线计算引擎", "c"),
			doc("f", "深层", "07. 大模型/子目录"),
			doc("g", "00-1. 技术栈全景"),
		],
		false,
	);
	const names = tree.map((n) => (n.kind === "folder" ? n.name : n.doc.name));
	expect(names).toEqual([
		"01. 底层基石",
		"02. 离线计算引擎",
		"07. 大模型",
		"00-1. 技术栈全景",
		"00. 全景导览",
		"10-1. 后面",
	]);
	const offline = tree[1];
	expect(offline?.count).toBe(2);
	expect(
		offline?.children[0]?.kind === "doc" &&
			offline.children[0].children[0]?.key,
	).toBe("d:e");
	expect(tree[2]?.children[0]?.key).toBe("f:/07. 大模型/子目录");
	expect(ancestorKeys(tree, "e")).toEqual(["f:/02. 离线计算引擎", "d:c"]);
	expect(ancestorKeys(tree, "missing")).toBeNull();
	expect(allBranchKeys(tree)).toEqual([
		"f:/01. 底层基石",
		"f:/02. 离线计算引擎",
		"d:c",
		"f:/07. 大模型",
		"f:/07. 大模型/子目录",
	]);
});

test("adds a space level and keeps parentId cycles visible", () => {
	const tree = buildDocTree(
		[
			doc("x", "X", "", "y", "vetta"),
			doc("y", "Y", "", "x", "vetta"),
			doc("z", "Z", "", "gone", "标签体系"),
		],
		true,
	);
	expect(tree.map((n) => n.kind === "folder" && n.name)).toEqual([
		"标签体系",
		"vetta",
	]);
	expect(tree.reduce((sum, n) => sum + n.count, 0)).toBe(3);
});
