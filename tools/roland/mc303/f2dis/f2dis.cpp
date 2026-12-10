// f2dis: a recursive-descent F2MC-16 listing tool around MAME's disassembler (f2mc16d.cpp, copied
// into re/roland/mc303/mame/, not in git). Written for the Roland MC-303 (Fujitsu MB90705, OS image
// mapped at F80000h-FFFFFFh); see docs/devices/roland-mc303.md.
//
//   f2dis <image> <load base hex> <listing out> [entries file: one hex address per line, '#' comments]
//
// Entry points: every interrupt / CALLV vector at FFFC00h-FFFFFFh (4 bytes: address low, high,
// bank, mode) that points into the image, plus the entries file. Branch and call targets are taken
// from the disassembler's text (the last operand, 0xNNNN in the current bank or 0xNNNNNN).
// Undecoded bytes are listed as data lines (16 a line) with their ASCII.
#include "emu.h"
#include "f2mc16d.h"

#include <algorithm>
#include <deque>
#include <fstream>
#include <iostream>
#include <map>
#include <regex>
#include <set>

class dasm : public f2mc16_disassembler {
public:
	using f2mc16_disassembler::disassemble;
	offs_t run(std::ostream &s, offs_t pc, const data_buffer &b) { return disassemble(s, pc, b, b); }
};

static std::vector<u8> mem(0x1000000, 0xff);

int main(int argc, char **argv) {
	if (argc < 4) {
		std::cerr << "usage: f2dis <image> <base hex> <out> [entries]\n";
		return 1;
	}
	std::ifstream in(argv[1], std::ios::binary);
	std::vector<u8> img((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
	u32 base = std::stoul(argv[2], nullptr, 16);
	for (size_t i = 0; i < img.size() && base + i < mem.size(); ++i) mem[base + i] = img[i];
	u32 end = base + u32(img.size());
	auto inImage = [&](u32 a) { return a >= base && a < end; };

	util::disasm_interface::data_buffer buf;
	buf.mem = mem.data();
	dasm d;

	std::deque<u32> todo;
	std::map<u32, std::set<u32>> refs;   // target -> sources
	std::map<u32, std::string> names;    // entry names
	for (int n = 0; n < 256; ++n) {
		u32 va = 0xfffffc - 4 * n;
		u32 t = mem[va] | (mem[va + 1] << 8) | (mem[va + 2] << 16);
		if (inImage(t) && !(mem[va] == 0xff && mem[va + 1] == 0xff)) {
			todo.push_back(t);
			names[t] += (names[t].empty() ? "" : ",") + std::string("vec") + std::to_string(n);
		}
	}
	if (argc > 4) {
		std::ifstream ef(argv[4]);
		std::string line;
		while (std::getline(ef, line)) {
			auto h = line.find('#');
			std::string a = line.substr(0, h);
			a.erase(std::remove_if(a.begin(), a.end(), ::isspace), a.end());
			if (a.empty()) continue;
			u32 t = std::stoul(a, nullptr, 16);
			todo.push_back(t);
			std::string nm = h == std::string::npos ? "entry" : line.substr(h + 1);
			while (!nm.empty() && isspace((unsigned char)nm[0])) nm.erase(0, 1);
			names[t] += (names[t].empty() ? "" : ",") + nm;
		}
	}

	std::map<u32, std::pair<u32, std::string>> code; // addr -> (len, text)
	std::regex last(R"((?:^|[ ,])0x([0-9A-F]{4}|[0-9A-F]{6})$)");
	while (!todo.empty()) {
		u32 pc = todo.front();
		todo.pop_front();
		while (inImage(pc) && !code.count(pc)) {
			std::ostringstream s;
			u32 r = d.run(s, pc, buf);
			u32 len = r & 0xffff;
			if (!len) break;
			std::string t = s.str();
			code[pc] = {len, t};
			std::string mn = t.substr(0, t.find(' '));
			std::smatch m;
			bool branch = mn[0] == 'B' || mn[0] == 'J' || mn.rfind("CALL", 0) == 0 || mn.rfind("CBNE", 0) == 0 ||
				mn.rfind("CWBNE", 0) == 0 || mn.rfind("DBNZ", 0) == 0 || mn.rfind("DWBNZ", 0) == 0 || mn.rfind("SBBS", 0) == 0;
			bool indirect = t.find('@') != std::string::npos && (mn == "JMP" || mn == "JMPP" || mn == "CALL" || mn == "CALLP");
			if (branch && !indirect && std::regex_search(t, m, last) && mn != "CALLV") {
				u32 v = std::stoul(m[1].str(), nullptr, 16);
				u32 tgt = m[1].length() == 6 ? v : ((pc & 0xff0000) | v);
				refs[tgt].insert(pc);
				if (inImage(tgt) && !code.count(tgt)) todo.push_back(tgt);
			}
			if (mn == "CALLV") {
				int n = std::stoi(t.substr(t.find('#') + 1));
				u32 va = 0xfffffc - 4 * n;
				u32 tgt = (pc & 0xff0000) | mem[va] | (mem[va + 1] << 8);
				refs[tgt].insert(pc);
				if (inImage(tgt) && !code.count(tgt)) todo.push_back(tgt);
			}
			bool stop = (r & util::disasm_interface::STEP_OUT) || mn == "BRA" || mn == "JMP" || mn == "JMPP" ||
				mn == "RET" || mn == "RETP" || mn == "RETI" || mn == "???";
			pc += len;
			if (stop) break;
		}
	}

	std::ofstream out(argv[3]);
	u32 a = base;
	char line[512];
	while (a < end) {
		auto it = code.find(a);
		if (it != code.end()) {
			if (refs.count(a) || names.count(a)) {
				std::string x;
				int k = 0;
				for (u32 s : refs[a]) {
					if (k++ == 12) { x += " ..."; break; }
					snprintf(line, sizeof line, " %06X", s);
					x += line;
				}
				snprintf(line, sizeof line, "\nL%06X:%s%s%s\n", a, names.count(a) ? (" ; " + names[a]).c_str() : "",
					x.empty() ? "" : " ; from", x.c_str());
				out << line;
			}
			std::string hex;
			for (u32 i = 0; i < it->second.first; ++i) {
				snprintf(line, sizeof line, "%02X", mem[a + i]);
				hex += line;
			}
			snprintf(line, sizeof line, "%06X  %-16s %s\n", a, hex.c_str(), it->second.second.c_str());
			out << line;
			a += it->second.first;
		} else {
			u32 n = 0;
			std::string hex, asc;
			while (a + n < end && !code.count(a + n) && n < 16) {
				u8 c = mem[a + n];
				snprintf(line, sizeof line, "%02X ", c);
				hex += line;
				asc += (c >= 32 && c < 127) ? char(c) : '.';
				++n;
			}
			bool ff = std::all_of(hex.begin(), hex.end(), [](char c) { return c == 'F' || c == ' '; });
			if (!ff) {
				snprintf(line, sizeof line, "%06X  db %-48s %s\n", a, hex.c_str(), asc.c_str());
				out << line;
			}
			a += n;
		}
	}
	std::cerr << code.size() << " instructions, " << refs.size() << " targets\n";
	return 0;
}
