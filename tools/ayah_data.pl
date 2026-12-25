#!/usr/bin/perl
# Builds js/ayahs.js for "Ayah practice": the Uthmani text of each ayah with quran.com's tajweed labels,
# split into words, plus each word's timing in al-Husary's murattal recitation (quran.com recitation 6,
# the same everyayah files the rest of the site uses).
# Usage: perl tools/ayah_data.pl <cache dir> > js/ayahs.js      (surahs listed in @SURAHS below)
use strict; use warnings; use utf8;
use JSON::PP;
binmode STDOUT, ':utf8'; binmode STDERR, ':utf8';
my $cache = shift or die "usage: ayah_data.pl <cache dir>\n";
mkdir $cache unless -d $cache;
my @SURAHS = (1, 78 .. 114);   # al-Fatiha and Juz' 'Amma

sub slurp { my $f = shift; open my $h, '<:raw', $f or die "$f: $!"; local $/; my $s = <$h>; close $h; $s }
sub get_json {
  my ($url, $file) = @_;
  my $path = "$cache/$file";
  unless (-s $path) { system('curl', '-s', '-m', '30', '-o', $path, $url) == 0 or die "fetch $url"; select(undef, undef, undef, 0.15); }
  return decode_json(slurp($path));
}

# The coloured text has spelling slips (ٱلْأَيَةَ for ٱلْـَٔايَةَ, أَتَـٰكَ for أَتَىٰكَ, كَانُواْ for كَانُوا۟ ...), so the spelling comes from
# quran.com's plain Uthmani text and only the rules come from the coloured one, carried over letter by letter.
sub plain_words {
  my $t = shift;
  $t =~ s/[\x{06DE}\x{06E9}\x{200C}\x{200D}\x{FEFF}]//g; $t =~ s/^\s+|\s+$//g;
  $t =~ s/\s+(?=[\x{06D6}-\x{06DC}](?:\s|$))//g;                       # a pause sign belongs to the word before it
  # iqlab: the mushaf writes one haraka + the small meem (كِرَامِۭ), and hamza below the ya in ٱمْرِىٍٕ
  $t =~ s/\x{064B}(?=[\x{06E2}\x{06ED}])/\x{064E}/g; $t =~ s/\x{064C}(?=[\x{06E2}\x{06ED}])/\x{064F}/g; $t =~ s/\x{064D}(?=[\x{06E2}\x{06ED}])/\x{0650}/g;
  $t =~ s/\x{0645}\x{0652}\x{0631}\x{0650}\x{0626}\x{064D}/\x{0645}\x{0652}\x{0631}\x{0650}\x{0649}\x{064D}\x{0655}/g;
  return split /\s+/, $t;
}
sub respell {
  my ($segs, $plain) = @_;
  my @o = map { my $s = $_; map { [$_, $s->[1], $s->[2]] } grep { !/[\x{200C}\x{200D}]/ } split //, $s->[0] } @$segs;
  my @p = split //, $plain;
  my @d; $d[$_][0] = $_ for 0 .. @o; $d[0][$_] = $_ for 0 .. @p;
  for my $i (1 .. @o) { for my $j (1 .. @p) {
    my $m = $d[$i-1][$j-1] + ($o[$i-1][0] eq $p[$j-1] ? 0 : 1);
    $m = $d[$i-1][$j] + 1 if $d[$i-1][$j] + 1 < $m; $m = $d[$i][$j-1] + 1 if $d[$i][$j-1] + 1 < $m;
    $d[$i][$j] = $m;
  } }
  my ($i, $j, @lab) = (scalar @o, scalar @p);
  while ($j > 0) {
    if ($i > 0 && $d[$i][$j] == $d[$i-1][$j-1] + ($o[$i-1][0] eq $p[$j-1] ? 0 : 1)) { $lab[$j-1] = [$o[$i-1][1], $o[$i-1][2]]; $i--; $j--; }
    elsif ($i > 0 && $d[$i][$j] == $d[$i-1][$j] + 1) { $i--; }
    else { $lab[$j-1] = ["", 0, 1]; $j--; }
  }
  # an alif added after a coloured tanween (ضَآلًّا) takes its colour
  for my $k (1 .. $#p) { $lab[$k] = $lab[$k-1] if $lab[$k][2] && $p[$k] eq "\x{0627}" && $p[$k-1] =~ /[\x{064B}\x{0651}]/ }
  my @new;
  for my $k (0 .. $#p) {
    my $c = $p[$k] =~ /[\x{06D6}-\x{06DB}]/ ? "\x{200C}$p[$k]" : $p[$k];
    if (@new && $new[-1][1] eq $lab[$k][0] && $new[-1][2] == $lab[$k][1]) { $new[-1][0] .= $c } else { push @new, [$c, @{$lab[$k]}] }
  }
  return \@new;
}

my (@out, %classes, @problems);
for my $n (@SURAHS) {
  my $ch = get_json("https://api.quran.com/api/v4/chapters/$n?language=en", "ch_$n.json")->{chapter};
  my $tj = get_json("https://api.quran.com/api/v4/quran/verses/uthmani_tajweed?chapter_number=$n", "tj_$n.json")->{verses};
  my %plain = map { $_->{verse_key} => $_->{text_uthmani} } @{get_json("https://api.quran.com/api/v4/quran/verses/uthmani?chapter_number=$n", "u_$n.json")->{verses}};
  my @ayahs;
  for my $v (@$tj) {
    my ($s, $a) = split /:/, $v->{verse_key};
    (my $html = $v->{text_uthmani_tajweed}) =~ s/<span class=end>.*?<\/span>//g;
    $html =~ s/^\s+|\s+$//g;
    # quran.com writes the dagger-alif madd of ٱلصِّرَٰطَ / ذَٰلِكَ as ٲ (alif with wavy hamza), which reads like a hamza:
    # use the dagger alif of the Madani mushaf.
    $html =~ s/\x{0672}/\x{0670}/g;
    # It also writes a medial alif maqsurah as ٮ (dotless ba, نَادَٮٰهُ), which some fonts lack: use the standard ى.
    $html =~ s/\x{066E}/\x{0649}/g;
    # <tajweed class=X>…</tajweed> marks the letters of a rule. A rule can span two words (e.g. ikhfa «ن ش»
    # across the space), so read the whole ayah as runs first, then split into words at spaces. Each segment is
    # [text, rule, run]: segments of one rule that were split across words share the same run number.
    my @runs; my $run = 0;
    while ($html =~ /\G(?:<tajweed class=([a-z_]+)>(.*?)<\/tajweed>|([^<]+))/gc) {
      if (defined $1) { push @runs, [$2, $1, ++$run]; $classes{$1}++; } else { push @runs, [$3, "", 0]; }
    }
    push @problems, "$s:$a: could not read [" . substr($html, pos($html) // 0, 40) . "]" if (pos($html) // 0) != length $html;
    my @words = ({ s => [] });
    for my $r (@runs) {
      my @parts = split / +/, $r->[0], -1;
      for my $i (0 .. $#parts) {
        push @words, { s => [] } if $i > 0;                     # a space inside this run starts a new word
        push @{$words[-1]{s}}, [$parts[$i], $r->[1], $r->[2]] if length $parts[$i];
      }
    }
    @words = grep { @{$_->{s}} } @words;
    # ۞ (hizb) and ۩ (sajdah) stand alone but aren't words: keep them beside the next / previous word (pre / post)
    my (@real, $pre);
    for my $w (@words) {
      my $txt = join '', map { $_->[0] } @{$w->{s}};
      if ($txt eq "\x{06DE}") { $pre = $txt; next }
      if ($txt eq "\x{06E9}" && @real) { $real[-1]{post} = $txt; next }
      if (defined $pre) { $w->{pre} = $pre; undef $pre }
      push @real, $w;
    }
    @words = @real;
    my @plain = plain_words($plain{"$s:$a"});
    if (@plain == @words) {
      for my $i (0 .. $#words) {
        my %had = map { $_->[2] => 1 } grep { $_->[1] } @{$words[$i]{s}};
        $words[$i]{s} = respell($words[$i]{s}, $plain[$i]);
        delete $had{$_->[2]} for @{$words[$i]{s}};
        # tanween rules: mark the letter that carries the tanween, not only its mark or the alif after it (صَ[فًّا] لَّا)
        my $sg = $words[$i]{s};
        if (@$sg > 1 && $sg->[-1][1] =~ /^(?:ikhafa|iqlab|idgham_ghunnah|idgham_wo_ghunnah)$/ && !$sg->[-2][1]
            && $sg->[-1][0] =~ /^[\x{064B}-\x{0655}\x{06D6}-\x{06ED}\x{200C}]*\x{0627}?[\x{064B}-\x{0655}\x{06D6}-\x{06ED}\x{200C}]*$/
            && $sg->[-2][0] =~ s/([\x{0621}-\x{064A}][\x{064B}-\x{0655}\x{0670}\x{06D6}-\x{06ED}]*)$//) {
          $sg->[-1][0] = $1 . $sg->[-1][0];
          splice @$sg, -2, 1 unless length $sg->[-2][0];
        }
        push @problems, "$s:$a word " . ($i + 1) . ": a rule was lost in respelling" if %had;
      }
    } else { push @problems, "$s:$a: " . scalar(@words) . " words but " . scalar(@plain) . " in the plain text" }
    # word timings (al-Husary murattal), by word position
    my $rec = get_json("https://api.quran.com/api/v4/recitations/6/by_ayah/$s:$a?fields=segments", "r_${s}_$a.json");
    my $af = $rec->{audio_files}[0];
    my %seg = map { $_->[1] => [$_->[2], $_->[3]] } @{$af->{segments} || []};
    for my $i (0 .. $#words) { if ($seg{$i + 1}) { $words[$i]{t} = $seg{$i + 1} } else { push @problems, "$s:$a word " . ($i + 1) . ": no timing" } }
    push @problems, "$s:$a: " . scalar(@words) . " words but " . scalar(keys %seg) . " timings" if keys %seg != @words;
    (my $file = $af->{url}) =~ s{^.*/}{};
    push @ayahs, { a => $a + 0, f => $file, w => \@words };
  }
  (my $name = $ch->{name_arabic}) =~ s/^الإن(?=فطار|شقاق)/الان/;   # hamzat al-wasl: الانفطار، الانشقاق
  push @out, { n => $n, ar => $name, en => $ch->{name_simple}, tr => $ch->{translated_name}{name}, ayahs => \@ayahs };
  printf STDERR "surah %3d %-12s %3d ayahs\n", $n, $ch->{name_simple}, scalar @ayahs;
}

my $json = JSON::PP->new->canonical->utf8(0);
print "// Ayah practice data: Uthmani text with quran.com tajweed labels, split into words, with al-Husary word timings.\n";
print "// Generated by tools/ayah_data.pl - do not edit by hand. Text and labels: quran.com (uthmani_tajweed); audio: everyayah.com.\n";
print "window.TAJWEED_AYAHS = ", $json->encode(\@out), ";\n";
print STDERR "tajweed labels used: ", join(", ", map { "$_ $classes{$_}" } sort { $classes{$b} <=> $classes{$a} } keys %classes), "\n";
print STDERR "PROBLEM: $_\n" for @problems;
print STDERR scalar(@problems) ? scalar(@problems) . " problems\n" : "no problems\n";
