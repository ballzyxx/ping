/*
	Handles everything related to the connection to the server
*/

const user_config = require('./config.json');
const spawn = require('child_process').spawn;

// how many measurements are kept (the lowest is used); at least 1 (2026-12-17: a bad value made the ping Infinity)
const cacheSize = () => Math.max(1, Math.floor(Number(user_config['maxPingCacheSize'])) || 1);

class Ping{
	constructor(mod) {
		this._faked = { stage: {}, end: {} };
		this._ping_array = [];
		this._old_method_init = false;
		this.ping = 0;
		this.jitter = 0;
		this._skill_cache = null;
		this._stopping = false;
		this.mod = mod;

		this.setup();
	}

	setup = () => {
		const { mod } = this;
		// this mod's own command instance: Toolbox removes its commands when the mod unloads
		const { command } = mod;

		mod.hook('S_ACTION_STAGE', 9, {order: 500, filter: {fake: null, silenced: null}}, this.s_action_stage);
		mod.hook('S_ACTION_END', 5, {order: 500, filter: {fake: null, silenced: null}}, this.s_action_end);

		command.add('ping', (x)=> {
			if(!this._ping_array.length) {
				command.message("Ping: no measurement yet.");
				return;
			}
			if(x === "x") {
				for(const ping of this._ping_array) {
					command.message("Ping sample: " + ping);
				}
			}
			const max = Math.max.apply(null, this._ping_array);
			const min = Math.min.apply(null, this._ping_array);

			let avg = 0;
			for(const x of this._ping_array) avg += x;
			avg = Math.floor(avg / this._ping_array.length);

			command.message(`Ping: min=${this.ping} avg=${avg} max=${max} variance=${max-min} jitter=${this.jitter}`);
		});

		if(user_config['fakePing'] !== false) {
			mod.hook('C_REQUEST_GAMESTAT_PING', 'raw', { order: 75 }, ()=> {
				mod.send('S_RESPONSE_GAMESTAT_PONG', 1, {});
				return false;
			});
		}

		if(user_config['usingVPN']) this.setup_old_ping_detection();
		else this.setup_listener();
	}

	// in the game and not on a loading screen (a ping request is only sent then)
	in_game = () => {
		try {
			const { game } = this.mod;
			return !!game && game.isIngame && !game.isInLoadingScreen;
		}catch(e) {
			return false;
		}
	}

	setup_old_ping_detection = (force_start=false) => {
		if(this._old_method_init) return;
		this._old_method_init = true;

		const { mod } = this;
		let my_info = {
			"timer": null,
			// ping requests on their way to the server, oldest first: the time ours was sent, 0 for another mod's.
			// The server answers them in order, so only the answer to our own request is measured.
			"sent": [],
			"own": false
		};
		this._my_info = my_info;

		// Toolbox timers: stopped by Toolbox when the mod unloads or you leave the game
		const start_timer = () => my_info['timer'] = mod.setTimeout(ping_server, 6000);
		// a block, not "() => mod.clearTimeout(...)": mod.clearTimeout returns false for a timer that isn't running, and a
		// raw hook that returns false BLOCKS the packet. Used as the S_LOAD_TOPO hook, that kept the game on the loading
		// screen forever (§216, 2026-12-17).
		const clear_timeout = () => { mod.clearTimeout(my_info['timer']); };

		const ping_server = () => {
			clear_timeout();
			my_info['own'] = true;
			try {
				mod.toServer('C_REQUEST_GAMESTAT_PING', 1, {});
			}finally {
				my_info['own'] = false;
			}
		};


		mod.hook('S_SPAWN_ME', 'raw', ()=> {
			// answers to requests sent before the loading screen have arrived by now
			my_info['sent'] = [];
			clear_timeout();
			start_timer();
		});

		// clear timeout
		mod.hook('S_LOAD_TOPO', 'raw', clear_timeout);
		mod.hook('S_RETURN_TO_LOBBY', 'raw', clear_timeout);

		// fake ping response from server
		mod.hook('C_REQUEST_GAMESTAT_PING', 'raw', {order: 100, filter: {fake: null}}, (code, data, incoming, fake)=> {
			if(!fake) {
				mod.setTimeout(()=> {
					mod.send('S_RESPONSE_GAMESTAT_PONG', 1, {});
				}, this.ping);
				return false;
			}

		});

		// remember every request that really goes to the server (last hook, so nothing blocks it after us)
		mod.hook('C_REQUEST_GAMESTAT_PING', 'raw', {order: Infinity, filter: {fake: null}}, ()=> {
			my_info['sent'].push(my_info['own'] ? Date.now() : 0);
			if(my_info['sent'].length > 20) my_info['sent'].shift();
		});

		// got ping response from server
		mod.hook('S_RESPONSE_GAMESTAT_PONG', 'raw', {order: 100, filter: {silenced: null}}, (code, data, incoming, fake)=> {
			const sent = my_info['sent'].length ? my_info['sent'].shift() : 0;
			if(sent) {
				this.add_ping_result(Date.now() - sent);

				clear_timeout();
				// start the next measurement, also when another mod blocked this answer before us
				start_timer();
			}
			return false;
		});

		if(force_start && !user_config['usingVPN']) this.stop_listener();
		// loaded (or switched over) while already in the game: no S_SPAWN_ME is coming, so measure now
		if(this.in_game()) ping_server();
	}

	setup_listener = () => {
		const { mod } = this;

		this._listener_buffer = '';
		try {
			const address = mod.dispatch.connection.serverConnection.remoteAddress;
			if(!address) throw new Error('no server address');
			const arr = [process.pid.toString(), String(user_config['pingRenewTimer']), address];
			// console.log(arr.join(" "));
			this.ping_checker = spawn(__dirname+'\\ConnectionStats.exe', arr);
		}catch(e) {
			this.listener_failed(e);
			return;
		}

		const checker = this.ping_checker;
		// the program could not be started (missing, blocked by an antivirus, ...)
		checker.on('error', (e)=> this.listener_failed(e));
		// the program stopped by itself: the ping would freeze at its last value
		checker.on('exit', (code)=> {
			if(!this._stopping && this.ping_checker === checker) this.listener_failed(new Error('ConnectionStats.exe stopped (exit code ' + code + ')'));
		});
		if(checker.stdout) checker.stdout.on('data', this.listener_response.bind(this));
	}

	// ConnectionStats.exe can't measure: use the ping requests through the game server instead
	listener_failed = (e) => {
		if(this._stopping || this._old_method_init) return;
		try {
			this.mod.warn('ConnectionStats.exe can\'t measure your ping (' + (e && e.message || e) + '); measuring with ping requests through the game server instead.');
		}catch(_) {}
		this.setup_old_ping_detection(true);
	}

	stop_listener = () => {
		const checker = this.ping_checker;
		this.ping_checker = null;
		if(!checker) return;
		try {
			checker.kill();
		}catch(e) {}
	}

	listener_response = (data) => {
		if(data == null) return;
		// Data format, one line per measurement: current_ping, min_ping, scuffed_jitter_algorithm
		// Output can arrive split or joined, so only whole lines are read.
		const lines = (this._listener_buffer + data.toString()).split(/\r?\n/);
		this._listener_buffer = lines.pop().slice(-200);

		for(const line of lines) {
			const arr = line.split(',');
			const current_ping = Number(arr[0]);
			const min_ping = Number(arr[1]);

			// Check if it's an invalid data entry
			if(arr.length < 2 || !Number.isFinite(current_ping) || !Number.isFinite(min_ping) || min_ping <= 0 || current_ping >= 50000) continue;

			this.add_ping_result(current_ping);
		}
	}

	add_ping_result = (ping) => {
		ping = Number(ping);
		if(!Number.isFinite(ping) || ping < 0) return;

		// Add data to the array
		this._ping_array.push(ping);

		// Keep at most maxPingCacheSize measurements
		while(this._ping_array.length > cacheSize()) this._ping_array.shift();

		// Update data
		this.ping = Math.min.apply(null, this._ping_array);
	}

	calculate_jitter = (key, skill_id) => {
		if(this.ping === 0) {
			this.setup_old_ping_detection(true);
		}

		const jitter = Date.now() - this._faked[key][skill_id] - this.ping;

		if(0 <= jitter && jitter <= user_config['maxAcceptedJitter']) return jitter;
		return this.jitter;
	}


	fix_event = (e, fake) => {
		const { library: { player } } = this.mod.require;

		if(player.job !== 9) return;

		if(fake && Math.floor(e.skill.id / 10000) === 21) {
			this._skill_cache = e.skill.id;
			return;
		}

		if((e.skill.id - (player.templateId * 100)) !== 8 || !this._skill_cache) return;
		e.skill.id = this._skill_cache;
	}

	s_action_stage = (e, fake) => {
		const { library: { player } } = this.mod.require;
		if(!player.isMe(e.gameId) || e.stage) return;

		this.fix_event(e, fake);
		if(fake) this._faked['stage'][e.skill.id] = Date.now();
		else this.jitter = this.calculate_jitter("stage", e.skill.id);
	}

	s_action_end = (e, fake) => {
		const { library: { player } } = this.mod.require;
		if(!player.isMe(e.gameId)) return;

		this.fix_event(e, fake);
		if(fake) this._faked['end'][e.skill.id] = Date.now();
		else this.jitter = this.calculate_jitter("end", e.skill.id);
	}

	destructor = () => {
		this._stopping = true;
		if(this._my_info) this.mod.clearTimeout(this._my_info['timer']);
		this.stop_listener();
	}
}


module.exports.NetworkMod = Ping;
module.exports.RequireInterface = (globalMod, clientMod, networkMod) => networkMod;
