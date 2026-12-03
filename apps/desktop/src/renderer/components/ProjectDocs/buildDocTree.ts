export interface TreeDoc {
	id: string;
	name: string;
	projectName: string;
	folderPath: string;
	parentId?: string | null;
}

export type DocTreeNode<D extends TreeDoc> =
	| {
			kind: "folder";
			key: string;
			name: string;
			count: number;
			children: DocTreeNode<D>[];
	  }
	| {
			kind: "doc";
			key: string;
			doc: D;
			count: number;
			children: DocTreeNode<D>[];
	  };

const byName = (a: string, b: string) =>
	a.localeCompare(b, "zh-Hans-CN", { numeric: true });

function sortNodes<D extends TreeDoc>(nodes: DocTreeNode<D>[]) {
	nodes.sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
		return byName(
			a.kind === "folder" ? a.name : a.doc.name,
			b.kind === "folder" ? b.name : b.doc.name,
		);
	});
	for (const node of nodes) {
		sortNodes(node.children);
		node.count = node.children.reduce(
			(sum, child) => sum + child.count,
			node.kind === "doc" ? 1 : 0,
		);
	}
}

/**
 * Mirrors the Miaoda report tree: folders come from `folderPath` ("a/b"),
 * a doc whose `parentId` points at another listed doc nests under it, and
 * `groupBySpace` adds the project space as the top folder level.
 */
export function buildDocTree<D extends TreeDoc>(
	docs: D[],
	groupBySpace: boolean,
): DocTreeNode<D>[] {
	const byId = new Map(docs.map((doc) => [doc.id, doc]));
	const docNodes = new Map<string, DocTreeNode<D>>(
		docs.map((doc) => [
			doc.id,
			{ kind: "doc", key: `d:${doc.id}`, doc, count: 1, children: [] },
		]),
	);
	const roots: DocTreeNode<D>[] = [];
	const folders = new Map<string, DocTreeNode<D>>();

	// A parentId cycle would leave every member unreachable; break it at the doc being placed.
	const nestsUnderParent = (doc: D) => {
		const seen = new Set([doc.id]);
		for (
			let id = doc.parentId;
			id && byId.has(id);
			id = byId.get(id)?.parentId
		) {
			if (seen.has(id)) return false;
			seen.add(id);
		}
		return Boolean(doc.parentId && byId.has(doc.parentId));
	};

	for (const doc of docs) {
		const node = docNodes.get(doc.id) as DocTreeNode<D>;
		if (nestsUnderParent(doc)) {
			docNodes.get(doc.parentId as string)?.children.push(node);
			continue;
		}
		const segments = [
			...(groupBySpace ? [doc.projectName || "未命名空间"] : []),
			...doc.folderPath
				.split("/")
				.map((s) => s.trim())
				.filter(Boolean),
		];
		let siblings = roots;
		let path = "";
		for (const name of segments) {
			path += `/${name}`;
			let folder = folders.get(path);
			if (!folder) {
				folder = {
					kind: "folder",
					key: `f:${path}`,
					name,
					count: 0,
					children: [],
				};
				folders.set(path, folder);
				siblings.push(folder);
			}
			siblings = folder.children;
		}
		siblings.push(node);
	}

	sortNodes(roots);
	return roots;
}

/** Keys of the nodes enclosing `docId`, outermost first; null when absent. */
export function ancestorKeys<D extends TreeDoc>(
	nodes: DocTreeNode<D>[],
	docId: string,
): string[] | null {
	for (const node of nodes) {
		if (node.kind === "doc" && node.doc.id === docId) return [];
		const inner = ancestorKeys(node.children, docId);
		if (inner) return [node.key, ...inner];
	}
	return null;
}

export function allBranchKeys<D extends TreeDoc>(
	nodes: DocTreeNode<D>[],
): string[] {
	return nodes.flatMap((node) =>
		node.children.length > 0 ? [node.key, ...allBranchKeys(node.children)] : [],
	);
}
