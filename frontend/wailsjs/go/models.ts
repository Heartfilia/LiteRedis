export namespace config {

	export class AppSettings {
	    revision: number;
	    key_scan_count: number;
	    hash_load_count: number;
	    list_load_count: number;
	    set_load_count: number;
	    zset_load_count: number;
	    stream_load_count: number;
	    search_history_limit: number;
	    key_display_mode: string;
	    font_size_level: string;
	    watermark_enabled: boolean;
	    watermark_text: string;
	    watermark_size: number;
	    watermark_angle: number;
	    watermark_opacity: number;
	    watermark_density: number;
	    language: string;
	    local_api_enabled: boolean;
	    scan_default_migrated: boolean;
	    local_api_port: number;
	    proxy_enabled: boolean;
	    proxy_url: string;
	    last_seen_version: string;
	    opened_release_notes?: Record<string, boolean>;
	    local_api_redis_enabled: boolean;
	    local_api_auth_disabled: boolean;
	    onboarding_done: boolean;
	    connection_tabs_enabled: boolean;
	    command_history?: string[];

	    static createFrom(source: any = {}) {
	        return new AppSettings(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.revision = source["revision"];
	        this.key_scan_count = source["key_scan_count"];
	        this.hash_load_count = source["hash_load_count"];
	        this.list_load_count = source["list_load_count"];
	        this.set_load_count = source["set_load_count"];
	        this.zset_load_count = source["zset_load_count"];
	        this.stream_load_count = source["stream_load_count"];
	        this.search_history_limit = source["search_history_limit"];
	        this.key_display_mode = source["key_display_mode"];
	        this.font_size_level = source["font_size_level"];
	        this.watermark_enabled = source["watermark_enabled"];
	        this.watermark_text = source["watermark_text"];
	        this.watermark_size = source["watermark_size"];
	        this.watermark_angle = source["watermark_angle"];
	        this.watermark_opacity = source["watermark_opacity"];
	        this.watermark_density = source["watermark_density"];
	        this.language = source["language"];
	        this.local_api_enabled = source["local_api_enabled"];
	        this.scan_default_migrated = source["scan_default_migrated"];
	        this.local_api_port = source["local_api_port"];
	        this.proxy_enabled = source["proxy_enabled"];
	        this.proxy_url = source["proxy_url"];
	        this.last_seen_version = source["last_seen_version"];
	        this.opened_release_notes = source["opened_release_notes"];
	        this.local_api_redis_enabled = source["local_api_redis_enabled"];
	        this.local_api_auth_disabled = source["local_api_auth_disabled"];
	        this.onboarding_done = source["onboarding_done"];
	        this.connection_tabs_enabled = source["connection_tabs_enabled"];
	        this.command_history = source["command_history"];
	    }
	}
	export class BatchKeyOutcome {
	    key: string;
	    status: string;
	    code?: string;

	    static createFrom(source: any = {}) {
	        return new BatchKeyOutcome(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.status = source["status"];
	        this.code = source["code"];
	    }
	}
	export class BatchKeyResult {
	    code?: string;
	    success: boolean;
	    affected: number;
	    failed: number;
	    message?: string;
	    outcomes?: BatchKeyOutcome[];

	    static createFrom(source: any = {}) {
	        return new BatchKeyResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.success = source["success"];
	        this.affected = source["affected"];
	        this.failed = source["failed"];
	        this.message = source["message"];
	        this.outcomes = this.convertValues(source["outcomes"], BatchKeyOutcome);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SSHConfig {
	    host: string;
	    port: number;
	    user: string;
	    password: string;
	    private_key_path?: string;
	    passphrase?: string;

	    static createFrom(source: any = {}) {
	        return new SSHConfig(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.port = source["port"];
	        this.user = source["user"];
	        this.password = source["password"];
	        this.private_key_path = source["private_key_path"];
	        this.passphrase = source["passphrase"];
	    }
	}
	export class ConnectionConfig {
	    id: string;
	    name: string;
	    sort_order: number;
	    group?: string;
	    environment?: string;
	    host: string;
	    port: number;
	    password: string;
	    username?: string;
	    tls_enabled: boolean;
	    tls_skip_verify: boolean;
	    tls_ca_file?: string;
	    read_only: boolean;
	    db: number;
	    is_cluster: boolean;
	    allow_cluster_scan: boolean;
	    cluster_addrs?: string[];
	    proxy_enabled: boolean;
	    proxy_url?: string;
	    icon_color?: string;
	    icon_text?: string;
	    ssh_enabled: boolean;
	    ssh_profile_id?: string;
	    ssh?: SSHConfig;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    updated_at: any;

	    static createFrom(source: any = {}) {
	        return new ConnectionConfig(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.sort_order = source["sort_order"];
	        this.group = source["group"];
	        this.environment = source["environment"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.password = source["password"];
	        this.username = source["username"];
	        this.tls_enabled = source["tls_enabled"];
	        this.tls_skip_verify = source["tls_skip_verify"];
	        this.tls_ca_file = source["tls_ca_file"];
	        this.read_only = source["read_only"];
	        this.db = source["db"];
	        this.is_cluster = source["is_cluster"];
	        this.allow_cluster_scan = source["allow_cluster_scan"];
	        this.cluster_addrs = source["cluster_addrs"];
	        this.proxy_enabled = source["proxy_enabled"];
	        this.proxy_url = source["proxy_url"];
	        this.icon_color = source["icon_color"];
	        this.icon_text = source["icon_text"];
	        this.ssh_enabled = source["ssh_enabled"];
	        this.ssh_profile_id = source["ssh_profile_id"];
	        this.ssh = this.convertValues(source["ssh"], SSHConfig);
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.updated_at = this.convertValues(source["updated_at"], null);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ConnectionOrderItem {
	    id: string;
	    group?: string;
	    sort_order: number;
	    // Go type: time
	    updated_at: any;

	    static createFrom(source: any = {}) {
	        return new ConnectionOrderItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.group = source["group"];
	        this.sort_order = source["sort_order"];
	        this.updated_at = this.convertValues(source["updated_at"], null);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CreateKeyRequest {
	    key: string;
	    type: string;
	    ttl: number;
	    string_value?: string;
	    field?: string;
	    value?: string;
	    list_value?: string;
	    member?: string;
	    score?: number;

	    static createFrom(source: any = {}) {
	        return new CreateKeyRequest(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.type = source["type"];
	        this.ttl = source["ttl"];
	        this.string_value = source["string_value"];
	        this.field = source["field"];
	        this.value = source["value"];
	        this.list_value = source["list_value"];
	        this.member = source["member"];
	        this.score = source["score"];
	    }
	}
	export class EditResult {
	    success: boolean;
	    code?: string;
	    message?: string;
	    edit_token?: string;

	    static createFrom(source: any = {}) {
	        return new EditResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.code = source["code"];
	        this.message = source["message"];
	        this.edit_token = source["edit_token"];
	    }
	}
	export class ImportSummary {
	    ssh_added?: number;
	    added: number;
	    updated: number;
	    skipped: number;
	    renamed: number;
	    updated_ids?: string[];
	    messages?: string[];

	    static createFrom(source: any = {}) {
	        return new ImportSummary(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ssh_added = source["ssh_added"];
	        this.added = source["added"];
	        this.updated = source["updated"];
	        this.skipped = source["skipped"];
	        this.renamed = source["renamed"];
	        this.updated_ids = source["updated_ids"];
	        this.messages = source["messages"];
	    }
	}
	export class StreamEntry {
	    id: string;
	    fields: Record<string, string>;

	    static createFrom(source: any = {}) {
	        return new StreamEntry(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.fields = source["fields"];
	    }
	}
	export class ZSetMember {
	    member: string;
	    score: number;

	    static createFrom(source: any = {}) {
	        return new ZSetMember(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.member = source["member"];
	        this.score = source["score"];
	    }
	}
	export class KeyValue {
	    key: string;
	    type: string;
	    ttl: number;
	    string_val?: string;
	    hash_val?: Record<string, string>;
	    list_val?: string[];
	    set_val?: string[];
	    zset_val?: ZSetMember[];
	    stream_val?: StreamEntry[];
	    has_more: boolean;
	    next_cursor: number;
	    next_offset: number;
	    next_stream_id?: string;
	    total_count: number;
	    truncated?: boolean;
	    read_only_reason?: string;
	    edit_token?: string;

	    static createFrom(source: any = {}) {
	        return new KeyValue(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.type = source["type"];
	        this.ttl = source["ttl"];
	        this.string_val = source["string_val"];
	        this.hash_val = source["hash_val"];
	        this.list_val = source["list_val"];
	        this.set_val = source["set_val"];
	        this.zset_val = this.convertValues(source["zset_val"], ZSetMember);
	        this.stream_val = this.convertValues(source["stream_val"], StreamEntry);
	        this.has_more = source["has_more"];
	        this.next_cursor = source["next_cursor"];
	        this.next_offset = source["next_offset"];
	        this.next_stream_id = source["next_stream_id"];
	        this.total_count = source["total_count"];
	        this.truncated = source["truncated"];
	        this.read_only_reason = source["read_only_reason"];
	        this.edit_token = source["edit_token"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MemoryKeyInfo {
	    key: string;
	    type: string;
	    size: number;
	    len?: number;
	    ttl: number;

	    static createFrom(source: any = {}) {
	        return new MemoryKeyInfo(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.type = source["type"];
	        this.size = source["size"];
	        this.len = source["len"];
	        this.ttl = source["ttl"];
	    }
	}
	export class MemoryPrefixStat {
	    prefix: string;
	    keys: number;
	    bytes: number;

	    static createFrom(source: any = {}) {
	        return new MemoryPrefixStat(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.prefix = source["prefix"];
	        this.keys = source["keys"];
	        this.bytes = source["bytes"];
	    }
	}
	export class MemoryTypeStat {
	    type: string;
	    keys: number;
	    bytes: number;

	    static createFrom(source: any = {}) {
	        return new MemoryTypeStat(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.keys = source["keys"];
	        this.bytes = source["bytes"];
	    }
	}
	export class MemoryReport {
	    conn_id: string;
	    db: number;
	    pattern: string;
	    scanned_keys: number;
	    total_keys: number;
	    total_bytes: number;
	    avg_key_bytes: number;
	    no_ttl_keys: number;
	    truncated: boolean;
	    size_unavailable: boolean;
	    size_source?: string;
	    size_unavailable_reason?: string;
	    memory_share_unavailable_reason?: string;
	    redis_used_memory_bytes: number;
	    memory_share_percent?: number;
	    memory_share_partial: boolean;
	    elapsed_ms: number;
	    big_keys: MemoryKeyInfo[];
	    prefixes: MemoryPrefixStat[];
	    types: MemoryTypeStat[];

	    static createFrom(source: any = {}) {
	        return new MemoryReport(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.conn_id = source["conn_id"];
	        this.db = source["db"];
	        this.pattern = source["pattern"];
	        this.scanned_keys = source["scanned_keys"];
	        this.total_keys = source["total_keys"];
	        this.total_bytes = source["total_bytes"];
	        this.avg_key_bytes = source["avg_key_bytes"];
	        this.no_ttl_keys = source["no_ttl_keys"];
	        this.truncated = source["truncated"];
	        this.size_unavailable = source["size_unavailable"];
	        this.size_source = source["size_source"];
	        this.size_unavailable_reason = source["size_unavailable_reason"];
	        this.memory_share_unavailable_reason = source["memory_share_unavailable_reason"];
	        this.redis_used_memory_bytes = source["redis_used_memory_bytes"];
	        this.memory_share_percent = source["memory_share_percent"];
	        this.memory_share_partial = source["memory_share_partial"];
	        this.elapsed_ms = source["elapsed_ms"];
	        this.big_keys = this.convertValues(source["big_keys"], MemoryKeyInfo);
	        this.prefixes = this.convertValues(source["prefixes"], MemoryPrefixStat);
	        this.types = this.convertValues(source["types"], MemoryTypeStat);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class OperationRecord {
	    id: string;
	    // Go type: time
	    at: any;
	    kind: string;
	    conn_id: string;
	    conn_name?: string;
	    db: number;
	    target_conn_id?: string;
	    target_conn_name?: string;
	    target_db?: number;
	    total: number;
	    succeeded: number;
	    skipped: number;
	    failed: number;
	    status: string;
	    code?: string;

	    static createFrom(source: any = {}) {
	        return new OperationRecord(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.at = this.convertValues(source["at"], null);
	        this.kind = source["kind"];
	        this.conn_id = source["conn_id"];
	        this.conn_name = source["conn_name"];
	        this.db = source["db"];
	        this.target_conn_id = source["target_conn_id"];
	        this.target_conn_name = source["target_conn_name"];
	        this.target_db = source["target_db"];
	        this.total = source["total"];
	        this.succeeded = source["succeeded"];
	        this.skipped = source["skipped"];
	        this.failed = source["failed"];
	        this.status = source["status"];
	        this.code = source["code"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class OperationRecordPage {
	    records: OperationRecord[];
	    total: number;

	    static createFrom(source: any = {}) {
	        return new OperationRecordPage(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.records = this.convertValues(source["records"], OperationRecord);
	        this.total = source["total"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class OperationRecordQuery {
	    conn_id?: string;
	    db: number;
	    kind?: string;
	    status?: string;
	    from?: string;
	    to?: string;
	    limit: number;
	    offset: number;

	    static createFrom(source: any = {}) {
	        return new OperationRecordQuery(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.conn_id = source["conn_id"];
	        this.db = source["db"];
	        this.kind = source["kind"];
	        this.status = source["status"];
	        this.from = source["from"];
	        this.to = source["to"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class OperationResult {
	    code?: string;
	    success: boolean;
	    message?: string;
	    disconnected?: boolean;

	    static createFrom(source: any = {}) {
	        return new OperationResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.success = source["success"];
	        this.message = source["message"];
	        this.disconnected = source["disconnected"];
	    }
	}
	export class RedisConnectionOverview {
	    conn_id: string;
	    conn_name: string;
	    host: string;
	    port: number;
	    current_db: number;
	    is_cluster: boolean;
	    redis_version: string;
	    role: string;
	    connected_clients: number;
	    instant_ops_per_sec: number;
	    total_keys: number;
	    used_memory: string;
	    used_memory_bytes: number;
	    uptime_days: number;
	    uptime_human: string;
	    max_memory_bytes: number;
	    keyspace_hits: number;
	    keyspace_misses: number;
	    evicted_keys: number;
	    blocked_clients: number;
	    hit_rate: number;

	    static createFrom(source: any = {}) {
	        return new RedisConnectionOverview(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.conn_id = source["conn_id"];
	        this.conn_name = source["conn_name"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.current_db = source["current_db"];
	        this.is_cluster = source["is_cluster"];
	        this.redis_version = source["redis_version"];
	        this.role = source["role"];
	        this.connected_clients = source["connected_clients"];
	        this.instant_ops_per_sec = source["instant_ops_per_sec"];
	        this.total_keys = source["total_keys"];
	        this.used_memory = source["used_memory"];
	        this.used_memory_bytes = source["used_memory_bytes"];
	        this.uptime_days = source["uptime_days"];
	        this.uptime_human = source["uptime_human"];
	        this.max_memory_bytes = source["max_memory_bytes"];
	        this.keyspace_hits = source["keyspace_hits"];
	        this.keyspace_misses = source["keyspace_misses"];
	        this.evicted_keys = source["evicted_keys"];
	        this.blocked_clients = source["blocked_clients"];
	        this.hit_rate = source["hit_rate"];
	    }
	}
	export class RedisConsoleResult {
	    code?: string;
	    success: boolean;
	    command: string;
	    output?: string;
	    error?: string;
	    elapsed_ms: number;
	    blocked?: boolean;

	    static createFrom(source: any = {}) {
	        return new RedisConsoleResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.success = source["success"];
	        this.command = source["command"];
	        this.output = source["output"];
	        this.error = source["error"];
	        this.elapsed_ms = source["elapsed_ms"];
	        this.blocked = source["blocked"];
	    }
	}
	export class RedisKey {
	    name: string;
	    type: string;
	    ttl: number;
	    count: number;

	    static createFrom(source: any = {}) {
	        return new RedisKey(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.ttl = source["ttl"];
	        this.count = source["count"];
	    }
	}

	export class SSHProfile {
	    id: string;
	    name: string;
	    ssh: SSHConfig;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    updated_at: any;

	    static createFrom(source: any = {}) {
	        return new SSHProfile(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.ssh = this.convertValues(source["ssh"], SSHConfig);
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.updated_at = this.convertValues(source["updated_at"], null);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SSHProfileResult {
	    success: boolean;
	    message?: string;
	    profile?: SSHProfile;
	    disconnected_ids?: string[];

	    static createFrom(source: any = {}) {
	        return new SSHProfileResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.message = source["message"];
	        this.profile = this.convertValues(source["profile"], SSHProfile);
	        this.disconnected_ids = source["disconnected_ids"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ScanResult {
	    keys: RedisKey[];
	    next_cursor: number;
	    has_more: boolean;

	    static createFrom(source: any = {}) {
	        return new ScanResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.keys = this.convertValues(source["keys"], RedisKey);
	        this.next_cursor = source["next_cursor"];
	        this.has_more = source["has_more"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SlowLogEntry {
	    id: number;
	    timestamp: number;
	    duration_us: number;
	    command: string;
	    client_addr?: string;
	    client_name?: string;
	    node?: string;

	    static createFrom(source: any = {}) {
	        return new SlowLogEntry(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.timestamp = source["timestamp"];
	        this.duration_us = source["duration_us"];
	        this.command = source["command"];
	        this.client_addr = source["client_addr"];
	        this.client_name = source["client_name"];
	        this.node = source["node"];
	    }
	}

	export class ThirdPartySkippedItem {
	    name: string;
	    reason: string;

	    static createFrom(source: any = {}) {
	        return new ThirdPartySkippedItem(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.reason = source["reason"];
	    }
	}
	export class ThirdPartyImportPreview {
	    platform: string;
	    file_name: string;
	    canceled?: boolean;
	    total: number;
	    importable: number;
	    skipped: number;
	    renamed?: number;
	    skipped_items?: ThirdPartySkippedItem[];
	    warnings?: string[];
	    token?: string;

	    static createFrom(source: any = {}) {
	        return new ThirdPartyImportPreview(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.platform = source["platform"];
	        this.file_name = source["file_name"];
	        this.canceled = source["canceled"];
	        this.total = source["total"];
	        this.importable = source["importable"];
	        this.skipped = source["skipped"];
	        this.renamed = source["renamed"];
	        this.skipped_items = this.convertValues(source["skipped_items"], ThirdPartySkippedItem);
	        this.warnings = source["warnings"];
	        this.token = source["token"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}


}

export namespace main {

	export class BatchPreview {
	    rows: redis.BatchKeyCheck[];
	    code?: string;

	    static createFrom(source: any = {}) {
	        return new BatchPreview(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rows = this.convertValues(source["rows"], redis.BatchKeyCheck);
	        this.code = source["code"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ConnectResult {
	    success: boolean;
	    stale?: boolean;
	    message?: string;
	    init_db: number;

	    static createFrom(source: any = {}) {
	        return new ConnectResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.stale = source["stale"];
	        this.message = source["message"];
	        this.init_db = source["init_db"];
	    }
	}
	export class ConnectionSnapshot {
	    connections: config.ConnectionConfig[];
	    disconnected: string[];

	    static createFrom(source: any = {}) {
	        return new ConnectionSnapshot(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connections = this.convertValues(source["connections"], config.ConnectionConfig);
	        this.disconnected = source["disconnected"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DiagnosticConnection {
	    id: string;
	    name: string;
	    host: string;
	    port: number;
	    connected: boolean;
	    latency_ms: number;
	    error?: string;

	    static createFrom(source: any = {}) {
	        return new DiagnosticConnection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.connected = source["connected"];
	        this.latency_ms = source["latency_ms"];
	        this.error = source["error"];
	    }
	}
	export class Diagnostics {
	    app_version: string;
	    platform: string;
	    config_path: string;
	    debug_log_path: string;
	    debug_log_size: number;
	    local_api_enabled: boolean;
	    local_api_running: boolean;
	    local_api_port: number;
	    connections: DiagnosticConnection[];
	    log_tail: string[];

	    static createFrom(source: any = {}) {
	        return new Diagnostics(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.app_version = source["app_version"];
	        this.platform = source["platform"];
	        this.config_path = source["config_path"];
	        this.debug_log_path = source["debug_log_path"];
	        this.debug_log_size = source["debug_log_size"];
	        this.local_api_enabled = source["local_api_enabled"];
	        this.local_api_running = source["local_api_running"];
	        this.local_api_port = source["local_api_port"];
	        this.connections = this.convertValues(source["connections"], DiagnosticConnection);
	        this.log_tail = source["log_tail"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LocalAPIInfo {
	    running: boolean;
	    port: number;
	    token: string;
	    error?: string;

	    static createFrom(source: any = {}) {
	        return new LocalAPIInfo(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.running = source["running"];
	        this.port = source["port"];
	        this.token = source["token"];
	        this.error = source["error"];
	    }
	}
	export class OperationFailure {
	    key: string;
	    code: string;
	    message: string;

	    static createFrom(source: any = {}) {
	        return new OperationFailure(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.code = source["code"];
	        this.message = source["message"];
	    }
	}
	export class OperationTask {
	    id: string;
	    kind: string;
	    conn_id: string;
	    db: number;
	    target_conn_id?: string;
	    target_db: number;
	    total: number;
	    processed: number;
	    succeeded: number;
	    skipped: number;
	    failed: number;
	    state: string;
	    message?: string;
	    failures: OperationFailure[];

	    static createFrom(source: any = {}) {
	        return new OperationTask(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.conn_id = source["conn_id"];
	        this.db = source["db"];
	        this.target_conn_id = source["target_conn_id"];
	        this.target_db = source["target_db"];
	        this.total = source["total"];
	        this.processed = source["processed"];
	        this.succeeded = source["succeeded"];
	        this.skipped = source["skipped"];
	        this.failed = source["failed"];
	        this.state = source["state"];
	        this.message = source["message"];
	        this.failures = this.convertValues(source["failures"], OperationFailure);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PrefixPreview {
	    rows: redis.PrefixCheck[];
	    code?: string;

	    static createFrom(source: any = {}) {
	        return new PrefixPreview(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rows = this.convertValues(source["rows"], redis.PrefixCheck);
	        this.code = source["code"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PubSubStatus {
	    running: boolean;
	    channels: string[];
	    patterns: string[];
	    count: number;
	    error?: string;

	    static createFrom(source: any = {}) {
	        return new PubSubStatus(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.running = source["running"];
	        this.channels = source["channels"];
	        this.patterns = source["patterns"];
	        this.count = source["count"];
	        this.error = source["error"];
	    }
	}
	export class ReleaseNotes {
	    version: string;
	    name: string;
	    body: string;
	    url: string;
	    found: boolean;

	    static createFrom(source: any = {}) {
	        return new ReleaseNotes(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.name = source["name"];
	        this.body = source["body"];
	        this.url = source["url"];
	        this.found = source["found"];
	    }
	}
	export class UpdateResult {
	    success: boolean;
	    message?: string;
	    release_url?: string;
	    asset_name?: string;
	    asset_path?: string;
	    needs_restart?: boolean;

	    static createFrom(source: any = {}) {
	        return new UpdateResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.message = source["message"];
	        this.release_url = source["release_url"];
	        this.asset_name = source["asset_name"];
	        this.asset_path = source["asset_path"];
	        this.needs_restart = source["needs_restart"];
	    }
	}
	export class VersionInfo {
	    version: string;
	    latest: string;
	    need_update: boolean;
	    release_url?: string;
	    checked_at?: string;
	    error?: string;

	    static createFrom(source: any = {}) {
	        return new VersionInfo(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.latest = source["latest"];
	        this.need_update = source["need_update"];
	        this.release_url = source["release_url"];
	        this.checked_at = source["checked_at"];
	        this.error = source["error"];
	    }
	}

}

export namespace redis {

	export class BatchKeyCheck {
	    key: string;
	    ttl: number;

	    static createFrom(source: any = {}) {
	        return new BatchKeyCheck(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.ttl = source["ttl"];
	    }
	}
	export class CompareSnapshot {
	    type: string;
	    ttl: number;
	    state: string;
	    rows: string[][];

	    static createFrom(source: any = {}) {
	        return new CompareSnapshot(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.ttl = source["ttl"];
	        this.state = source["state"];
	        this.rows = source["rows"];
	    }
	}
	export class ConflictSnapshot {
	    exists: boolean;
	    type: string;
	    value: string;
	    truncated: boolean;
	    binary: boolean;
	    total_bytes: number;

	    static createFrom(source: any = {}) {
	        return new ConflictSnapshot(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.exists = source["exists"];
	        this.type = source["type"];
	        this.value = source["value"];
	        this.truncated = source["truncated"];
	        this.binary = source["binary"];
	        this.total_bytes = source["total_bytes"];
	    }
	}
	export class ConnectionDiagnosticStage {
	    stage: string;
	    status: string;
	    duration_ms: number;
	    code: string;
	    hint: string;

	    static createFrom(source: any = {}) {
	        return new ConnectionDiagnosticStage(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.stage = source["stage"];
	        this.status = source["status"];
	        this.duration_ms = source["duration_ms"];
	        this.code = source["code"];
	        this.hint = source["hint"];
	    }
	}
	export class ConnectionDiagnosis {
	    stages: ConnectionDiagnosticStage[];

	    static createFrom(source: any = {}) {
	        return new ConnectionDiagnosis(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.stages = this.convertValues(source["stages"], ConnectionDiagnosticStage);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

	export class KeyInspection {
	    name: string;
	    type: string;
	    ttl: number;
	    bytes: number;
	    count: number;

	    static createFrom(source: any = {}) {
	        return new KeyInspection(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.ttl = source["ttl"];
	        this.bytes = source["bytes"];
	        this.count = source["count"];
	    }
	}
	export class PrefixCheck {
	    key: string;
	    target: string;
	    status: string;

	    static createFrom(source: any = {}) {
	        return new PrefixCheck(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.target = source["target"];
	        this.status = source["status"];
	    }
	}
	export class StringRangePreview {
	    offset: number;
	    next_offset: number;
	    total_bytes: number;
	    has_more: boolean;
	    value: string;
	    binary: boolean;
	    encoding: string;
	    start: number;
	    end: number;

	    static createFrom(source: any = {}) {
	        return new StringRangePreview(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.offset = source["offset"];
	        this.next_offset = source["next_offset"];
	        this.total_bytes = source["total_bytes"];
	        this.has_more = source["has_more"];
	        this.value = source["value"];
	        this.binary = source["binary"];
	        this.encoding = source["encoding"];
	        this.start = source["start"];
	        this.end = source["end"];
	    }
	}
	export class ValueSearchKey {
	    name: string;
	    type: string;

	    static createFrom(source: any = {}) {
	        return new ValueSearchKey(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	    }
	}
	export class ValueSearchMatch {
	    kind?: string;
	    location?: string;
	    offset?: number;
	    before?: string;
	    match?: string;
	    after?: string;
	    anchor?: string;

	    static createFrom(source: any = {}) {
	        return new ValueSearchMatch(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.location = source["location"];
	        this.offset = source["offset"];
	        this.before = source["before"];
	        this.match = source["match"];
	        this.after = source["after"];
	        this.anchor = source["anchor"];
	    }
	}
	export class ValueSearchRequest {
	    id: string;
	    keys: ValueSearchKey[];
	    query: string;
	    case_sensitive: boolean;
	    environment: string;
	    confirmed: boolean;
	    total: number;
	    offset: number;

	    static createFrom(source: any = {}) {
	        return new ValueSearchRequest(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.keys = this.convertValues(source["keys"], ValueSearchKey);
	        this.query = source["query"];
	        this.case_sensitive = source["case_sensitive"];
	        this.environment = source["environment"];
	        this.confirmed = source["confirmed"];
	        this.total = source["total"];
	        this.offset = source["offset"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ValueSearchRow {
	    key: string;
	    type: string;
	    state: string;
	    match_count?: number;
	    kind?: string;
	    location?: string;
	    offset?: number;
	    before?: string;
	    match?: string;
	    after?: string;
	    anchor?: string;
	    additional?: ValueSearchMatch[];

	    static createFrom(source: any = {}) {
	        return new ValueSearchRow(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.type = source["type"];
	        this.state = source["state"];
	        this.match_count = source["match_count"];
	        this.kind = source["kind"];
	        this.location = source["location"];
	        this.offset = source["offset"];
	        this.before = source["before"];
	        this.match = source["match"];
	        this.after = source["after"];
	        this.anchor = source["anchor"];
	        this.additional = this.convertValues(source["additional"], ValueSearchMatch);
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ValueSearchResult {
	    code?: string;
	    rows?: ValueSearchRow[];
	    read_bytes: number;
	    delay_ms: number;

	    static createFrom(source: any = {}) {
	        return new ValueSearchResult(source);
	    }

	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.rows = this.convertValues(source["rows"], ValueSearchRow);
	        this.read_bytes = source["read_bytes"];
	        this.delay_ms = source["delay_ms"];
	    }

		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}
