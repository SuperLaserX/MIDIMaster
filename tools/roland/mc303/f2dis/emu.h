// Minimal stand-in for MAME's emu.h, enough to compile MAME's F2MC-16 disassembler
// (src/devices/cpu/f2mc16/f2mc16d.cpp, BSD-3-Clause, copied into re/roland/mc303/mame/, not in git)
// outside MAME. Used by f2dis.cpp (the MC-303 listing tool).
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <ostream>
#include <sstream>
#include <string>
#include <string_view>
#include <type_traits>
#include <vector>

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef uint64_t u64;
typedef int8_t s8;
typedef int16_t s16;
typedef int32_t s32;
typedef int64_t s64;
typedef uint32_t offs_t;

template <typename T> constexpr T BIT(T x, int n) { return (x >> n) & T(1); }
template <typename T> constexpr T BIT(T x, int n, int len) { return (x >> n) & ((T(1) << len) - 1); }

namespace util {

struct fmt_arg {
	bool is_str = false, is_signed = false;
	long long s = 0;
	unsigned long long u = 0;
	std::string str;
};

template <typename T> fmt_arg make_arg(const T &v) {
	fmt_arg a;
	if constexpr (std::is_convertible_v<T, std::string_view>) {
		a.is_str = true;
		a.str = std::string(std::string_view(v));
	} else if constexpr (std::is_signed_v<T>) {
		a.is_signed = true;
		a.s = (long long)v;
		a.u = (unsigned long long)(long long)v;
	} else {
		a.u = (unsigned long long)v;
		a.s = (long long)v;
	}
	return a;
}

inline void format_into(std::ostream &os, const char *fmt, const std::vector<fmt_arg> &args) {
	size_t ai = 0;
	for (const char *p = fmt; *p; ++p) {
		if (*p != '%') { os << *p; continue; }
		if (p[1] == '%') { os << '%'; ++p; continue; }
		std::string spec = "%";
		++p;
		while (*p && strchr("-+ #0123456789.", *p)) spec += *p++;
		while (*p && strchr("hlLzjt", *p)) ++p; // drop length modifiers
		char conv = *p;
		char buf[256];
		const fmt_arg &a = ai < args.size() ? args[ai] : fmt_arg();
		++ai;
		if (conv == 's') {
			std::string sp = spec + "s";
			snprintf(buf, sizeof buf, sp.c_str(), a.str.c_str());
		} else if (conv == 'c') {
			std::string sp = spec + "c";
			snprintf(buf, sizeof buf, sp.c_str(), (int)a.u);
		} else if (conv == 'd' || conv == 'i') {
			std::string sp = spec + "lld";
			snprintf(buf, sizeof buf, sp.c_str(), a.s);
		} else {
			std::string sp = spec + "ll" + conv;
			snprintf(buf, sizeof buf, sp.c_str(), a.u);
		}
		os << buf;
		if (!*p) break;
	}
}

template <typename... Args> void stream_format(std::ostream &os, const char *fmt, const Args &...args) {
	std::vector<fmt_arg> v{make_arg(args)...};
	format_into(os, fmt, v);
}

class disasm_interface {
public:
	static constexpr u32 SUPPORTED = 0x80000000;
	static constexpr u32 STEP_OUT = 0x40000000;
	static constexpr u32 STEP_OVER = 0x20000000;
	static constexpr u32 STEP_COND = 0x10000000;
	static constexpr u32 LENGTHMASK = 0x0000ffff;
	static constexpr u32 PAGED = 0x0001;

	class data_buffer {
	public:
		const u8 *mem = nullptr; // 16 MB flat image
		u8 r8(offs_t a) const { return mem[a & 0xffffff]; }
		u16 r16(offs_t a) const { return r8(a) | (r8(a + 1) << 8); }
		u32 r32(offs_t a) const { return r16(a) | (u32(r16(a + 2)) << 16); }
	};

	virtual ~disasm_interface() {}
	virtual u32 opcode_alignment() const = 0;
	virtual u32 interface_flags() const = 0;
	virtual u32 page_address_bits() const { return 0; }
	virtual offs_t disassemble(std::ostream &stream, offs_t pc, const data_buffer &opcodes, const data_buffer &params) = 0;
};

} // namespace util
