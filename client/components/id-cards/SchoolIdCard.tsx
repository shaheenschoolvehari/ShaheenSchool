'use client';

import { applyDesignNative, getDesign, resolveElements, resolveTheme, themeToCssVars } from './engine';
import { QrCode, scanUrl } from './QrCode';
import {
    formatValidUntil,
    type IdCardDesignKey,
    type IdCardEngine,
    type IdCardKind,
    type IdCardPerson,
    type SchoolCardInfo,
} from './types';
import './id-cards.css';

function initials(name: string) {
    return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'ID';
}

function Photo({ person, show }: { person: IdCardPerson; show: boolean }) {
    if (!show) return null;
    if (person.photoUrl) return <img src={person.photoUrl} alt="" className="idc-photo" decoding="async" loading="eager" />;
    return <div className="idc-photo-fallback">{initials(person.name)}</div>;
}

function QrBox({
    kind, id, sizeMm, mode, pos,
}: {
    kind: IdCardKind;
    id: string | number;
    sizeMm: number;
    mode: 'slot' | 'footer';
    pos: 'br' | 'bl' | 'bc' | 'tr';
}) {
    return (
        <div className={mode === 'footer' ? 'idc-qr-flow' : `idc-qr-slot idc-qr-${pos}`}>
            <QrCode value={scanUrl(kind, id)} sizeMm={sizeMm} />
        </div>
    );
}

export function SchoolIdCard({
    kind, design, person, school, validUntil, layout, nativeSize = false, hideQr = false,
}: {
    kind: IdCardKind;
    design: IdCardDesignKey;
    person: IdCardPerson;
    school: SchoolCardInfo;
    validUntil?: string | null;
    layout: IdCardEngine;
    nativeSize?: boolean;
    hideQr?: boolean;
}) {
    const engine = nativeSize ? applyDesignNative(design, layout) : layout;
    const def = getDesign(design);
    const validText = formatValidUntil(validUntil);
    const showPhoto = engine.showPhoto !== false;
    const theme = resolveTheme(design, engine.themes?.[design]);
    const el = resolveElements(design, engine);
    const showQr = !hideQr && el.qrShow;
    const showId = kind === 'student' && el.showAdmission && !!person.admissionNo;
    const roleLabel = kind === 'student' ? 'Class-Section' : 'Job role';
    const cardTitle = kind === 'student' ? 'Student ID Card' : 'Employee ID Card';
    const useFooterQr = def.qrMode === 'footer';
    const showHeroName = def.fieldLayout === 'rows' && (def.structure === 'hero' || def.titleMode === 'none');

    const cls = [
        'idc-card',
        `idc-d-${design}`,
        `idc-struct-${def.structure}`,
        `idc-orient-${engine.orientation}`,
        `idc-shape-${engine.photoShape}`,
        `idc-pos-${engine.photoPosition}`,
        showQr ? 'idc-has-qr' : '',
        showQr ? `idc-qrmode-${def.qrMode}` : '',
        showQr ? `idc-qrpos-${def.qrPos}` : '',
    ].filter(Boolean).join(' ');

    const logo = school.logoUrl ? (
        <img src={school.logoUrl} alt="" className="idc-logo" />
    ) : (
        <div className="idc-logo idc-logo-fallback">{initials(school.schoolName || 'S')}</div>
    );

    const schoolName = <div className="idc-school">{school.schoolName || 'School'}</div>;
    const titleEl = <div className="idc-card-title">{cardTitle}</div>;

    const qr = showQr ? (
        <QrBox kind={kind} id={person.id} sizeMm={el.qrSize} mode={def.qrMode} pos={def.qrPos} />
    ) : null;

    const rows = (
        <div className="idc-rows">
            {!showHeroName && <div className="idc-row"><span>Name</span><b>{person.name}</b></div>}
            {showId && <div className="idc-row"><span>Student ID</span><b>{person.admissionNo}</b></div>}
            <div className="idc-row"><span>{roleLabel}</span><b>{person.subtitle || '—'}</b></div>
            <div className="idc-row"><span>Valid till</span><b>{validText}</b></div>
        </div>
    );

    const stacked = (
        <div className="idc-meta">
            <div className="idc-name">{person.name}</div>
            <div className="idc-role">{person.subtitle || '—'}</div>
            {showId && <div className="idc-id">Student ID: {person.admissionNo}</div>}
            {!useFooterQr && <div className="idc-valid">Valid till {validText}</div>}
        </div>
    );

    const fields = def.fieldLayout === 'rows' ? (
        <>
            {showHeroName && <div className="idc-name">{person.name}</div>}
            {rows}
        </>
    ) : stacked;

    const footer = (
        <div className="idc-footer">
            <div className="idc-valid">Valid till {validText}</div>
            {useFooterQr ? qr : null}
        </div>
    );

    const style = themeToCssVars(theme, engine, design);

    if (def.structure === 'split') {
        return (
            <article className={cls} style={style}>
                <div className="idc-side">
                    {logo}
                    <Photo person={person} show={showPhoto} />
                </div>
                <div className="idc-main">
                    {schoolName}
                    {stacked}
                    {footer}
                </div>
            </article>
        );
    }

    if (def.structure === 'lanyard' || def.structure === 'crest') {
        return (
            <article className={cls} style={style}>
                {def.structure === 'lanyard' && <div className="idc-hole" />}
                {logo}
                {schoolName}
                <Photo person={person} show={showPhoto} />
                {stacked}
                {footer}
            </article>
        );
    }

    if (def.structure === 'hero') {
        return (
            <article className={cls} style={style}>
                <div className="idc-header">{logo}{schoolName}</div>
                <div className="idc-hero-photo"><Photo person={person} show={showPhoto} /></div>
                {fields}
                {!useFooterQr && qr}
            </article>
        );
    }

    if (def.structure === 'banner') {
        return (
            <article className={cls} style={style}>
                <div className="idc-header">
                    {logo}
                    <div className="idc-header-text">
                        {schoolName}
                        {def.titleMode === 'header' && titleEl}
                    </div>
                </div>
                {def.titleMode === 'body' && titleEl}
                <div className="idc-body">
                    <Photo person={person} show={showPhoto} />
                    <div className="idc-main">{fields}</div>
                </div>
                {!useFooterQr && qr}
            </article>
        );
    }

    return (
        <article className={cls} style={style}>
            <div className="idc-header">{logo}{schoolName}</div>
            <div className="idc-body">
                <Photo person={person} show={showPhoto} />
                {stacked}
            </div>
            {footer}
        </article>
    );
}

export function SamplePerson(kind: IdCardKind): IdCardPerson {
    return kind === 'employee'
        ? { id: 'sample-emp', name: 'Sara Ahmed', subtitle: 'Senior Teacher' }
        : { id: 'sample-stu', name: 'Ali Hassan', subtitle: 'Class 5 — A', admissionNo: 'ADM-0001' };
}
