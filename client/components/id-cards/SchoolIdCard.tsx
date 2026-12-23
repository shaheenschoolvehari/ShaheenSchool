'use client';

import { getDesign, resolveElements, resolveTheme, themeToCssVars } from './engine';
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

function Photo({
    person, show,
}: { person: IdCardPerson; show: boolean }) {
    if (!show) return null;
    if (person.photoUrl) {
        return <img src={person.photoUrl} alt="" className="idc-photo" />;
    }
    return <div className="idc-photo-fallback">{initials(person.name)}</div>;
}

export function SchoolIdCard({
    kind,
    design,
    person,
    school,
    validUntil,
    layout,
}: {
    kind: IdCardKind;
    design: IdCardDesignKey;
    person: IdCardPerson;
    school: SchoolCardInfo;
    validUntil?: string | null;
    layout: IdCardEngine;
}) {
    const def = getDesign(design);
    const validText = `Valid till ${formatValidUntil(validUntil)}`;
    const showPhoto = layout.showPhoto !== false;
    const theme = resolveTheme(design, layout.themes?.[design]);
    const el = resolveElements(design, layout);
    const qrValue = scanUrl(kind, person.id);
    const showQr = el.qrShow;
    const showId = kind === 'student' && el.showAdmission && !!person.admissionNo;

    const cls = [
        'idc-card',
        `idc-d-${design}`,
        `idc-struct-${def.structure}`,
        `idc-orient-${layout.orientation || 'landscape'}`,
        `idc-shape-${layout.photoShape || 'rounded'}`,
        `idc-pos-${layout.photoPosition || 'left'}`,
    ].filter(Boolean).join(' ');

    const logo = school.logoUrl ? (
        <img src={school.logoUrl} alt="" className="idc-logo" />
    ) : (
        <div className="idc-logo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 800, color: theme.primary }}>
            {initials(school.schoolName || 'S')}
        </div>
    );

    const schoolName = <div className="idc-school">{school.schoolName || 'School'}</div>;
    const personName = <div className="idc-name">{person.name}</div>;
    const role = <div className="idc-role">{person.subtitle || '—'}</div>;
    const idLine = showId ? <div className="idc-id">Student ID: {person.admissionNo}</div> : null;
    const valid = <div className="idc-valid">{validText}</div>;
    const qr = showQr ? <QrCode value={qrValue} sizeMm={el.qrSize} /> : null;

    const meta = (
        <div className="idc-meta">
            {personName}
            {role}
            {idLine}
        </div>
    );

    const footer = (
        <div className="idc-footer">
            {valid}
            {qr}
        </div>
    );

    const style = themeToCssVars(theme, layout, design);

    if (def.structure === 'split') {
        return (
            <article className={cls} style={style}>
                <div className="idc-side">
                    {logo}
                    <Photo person={person} show={showPhoto} />
                </div>
                <div className="idc-main">
                    {schoolName}
                    {meta}
                    {footer}
                </div>
            </article>
        );
    }

    if (def.structure === 'lanyard') {
        return (
            <article className={cls} style={style}>
                <div className="idc-hole" />
                {logo}
                {schoolName}
                <Photo person={person} show={showPhoto} />
                {meta}
                {footer}
            </article>
        );
    }

    if (def.structure === 'crest') {
        return (
            <article className={cls} style={style}>
                {logo}
                {schoolName}
                <Photo person={person} show={showPhoto} />
                {meta}
                {footer}
            </article>
        );
    }

    if (def.structure === 'hero') {
        return (
            <article className={cls} style={style}>
                <div className="idc-header">{logo}{schoolName}</div>
                <div className="idc-hero-photo"><Photo person={person} show={showPhoto} /></div>
                {meta}
                {footer}
            </article>
        );
    }

    if (def.structure === 'banner') {
        return (
            <article className={cls} style={style}>
                <div className="idc-header">{logo}{schoolName}</div>
                <div className="idc-body">
                    <Photo person={person} show={showPhoto} />
                    {meta}
                    {qr}
                </div>
                <div className="idc-footer">{valid}</div>
            </article>
        );
    }

    return (
        <article className={cls} style={style}>
            <div className="idc-header">{logo}{schoolName}</div>
            <div className="idc-body">
                <Photo person={person} show={showPhoto} />
                {meta}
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
